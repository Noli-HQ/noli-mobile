import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationOperateScope } from "@noli/contracts/auth";
import type { EnvironmentId } from "@noli/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import {
  attachmentUploadError,
  createAttachmentUploadRegistry,
} from "@noli/client-runtime/state/attachment-uploads";
import { verifyPersistedAttachmentUpload } from "@noli/client-runtime/state/attachments";
import * as Atom from "effect/reactivity/Atom";

import { uploadComposerAttachment } from "../lib/attachmentUpload";
import { retainComposerAttachmentFileForPreview } from "../lib/composerAttachmentPreviewRetention";
import {
  isFileBackedComposerAttachment,
  type DraftComposerAttachment,
} from "../lib/composerImages";
import {
  composerAttachmentUploadKey,
  composerDraftEnvironmentId,
  canUploadComposerAttachment,
  type ComposerAttachmentUploadState,
} from "../lib/composerAttachmentUploadQueue";
import {
  isLargeFileAttachment,
  type UploadRouteConnection,
} from "../lib/fileAttachmentUploadLimit";
import { appAtomRegistry } from "./atom-registry";
import { assetEnvironment } from "./assets";
import { environmentServerConfigsAtom } from "./server";
import {
  flattenQueuedThreadMessages,
  threadOutboxManager,
  modifyThreadOutboxMessage,
  type QueuedThreadMessage,
} from "./thread-outbox";
import { editingQueuedMessageIdsAtom } from "./use-thread-outbox";
import {
  ComposerDraftPersistenceError,
  type ComposerDraft,
  composerDraftsAtom,
  composerDraftUploadSourcesAtom,
  ensureComposerDraftsLoaded,
  flushComposerDrafts,
  setComposerDraftAttachmentUpload,
} from "./use-composer-drafts";
import { environmentSession, readEnvironmentScope, sessionHasScope } from "./session";
import { workspaceConnections } from "./workspace";

const isComposerDraftPersistenceError = Schema.is(ComposerDraftPersistenceError);

export {
  composerAttachmentUploadBlockReason,
  composerAttachmentsStillUploading,
} from "../lib/composerAttachmentUploadQueue";

export const composerAttachmentUploadsAtom = Atom.make<
  Readonly<Record<string, ComposerAttachmentUploadState>>
>({}).pipe(Atom.keepAlive);
const uploadStateAtom = Atom.family((key: string) =>
  Atom.map(composerAttachmentUploadsAtom, (states) => states[key]),
);
let uploadQueue: ReturnType<typeof createComposerUploadRegistry> | null = null;

export function useComposerAttachmentUploadState(
  environmentId: EnvironmentId | undefined,
  attachmentId: string,
) {
  return useAtomValue(
    uploadStateAtom(environmentId ? composerAttachmentUploadKey(environmentId, attachmentId) : ""),
  );
}

const MAX_LARGE_CONCURRENT_UPLOADS_PER_ENV = 2;
const LARGE_UPLOAD_KEEP_AWAKE_TAG = "noli-large-attachment-upload";

export function hasActiveLargeComposerUpload(
  environmentId: EnvironmentId | undefined,
  attachments: ReadonlyArray<Pick<DraftComposerAttachment, "id" | "sizeBytes">>,
  states: Readonly<Record<string, ComposerAttachmentUploadState>>,
): boolean {
  if (environmentId === undefined) return false;
  return attachments.some((attachment) => {
    if (!isLargeFileAttachment(attachment)) return false;
    return (
      states[composerAttachmentUploadKey(environmentId, attachment.id)]?.status === "uploading"
    );
  });
}

export function useHasActiveLargeUpload(
  environmentId: EnvironmentId | undefined,
  attachments: ReadonlyArray<Pick<DraftComposerAttachment, "id" | "sizeBytes">>,
): boolean {
  const states = useAtomValue(composerAttachmentUploadsAtom);
  return hasActiveLargeComposerUpload(environmentId, attachments, states);
}

export function retryComposerAttachmentUpload(environmentId: EnvironmentId, attachmentId: string) {
  if (!readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) return;
  uploadQueue?.retry(composerAttachmentUploadKey(environmentId, attachmentId));
}

type ComposerAttachmentUploadRequest = {
  readonly environmentId: EnvironmentId;
  readonly attachment: DraftComposerAttachment;
};

export function composerAttachmentUploadRequests(input: {
  readonly drafts: Readonly<Record<string, Pick<ComposerDraft, "attachments" | "project">>>;
  readonly queuedMessagesByThreadKey: Parameters<typeof flattenQueuedThreadMessages>[0];
  /** An edited message's attachments upload through its editor draft. */
  readonly editingQueuedMessageIds: Readonly<Record<string, true>>;
  /** Every environment the client knows, so a draft key never resolves to a shorter connected prefix. */
  readonly knownEnvironmentIds: Iterable<EnvironmentId>;
  readonly connectedEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly operableEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly serverConfigs: ReadonlyMap<
    EnvironmentId,
    Parameters<typeof canUploadComposerAttachment>[1]
  >;
  readonly connections?: ReadonlyMap<EnvironmentId, UploadRouteConnection | null>;
}): ReadonlyArray<ComposerAttachmentUploadRequest> {
  const queued = flattenQueuedThreadMessages(input.queuedMessagesByThreadKey);
  const uploadable = (
    environmentId: EnvironmentId | null,
    attachments: ReadonlyArray<DraftComposerAttachment>,
  ): ReadonlyArray<ComposerAttachmentUploadRequest> =>
    environmentId === null ||
    !input.connectedEnvironmentIds.has(environmentId) ||
    !input.operableEnvironmentIds.has(environmentId)
      ? []
      : attachments
          .filter((attachment) =>
            canUploadComposerAttachment(
              attachment,
              input.serverConfigs.get(environmentId),
              input.connections?.get(environmentId) ?? null,
            ),
          )
          .map((attachment) => ({ environmentId, attachment }));
  return [
    ...Object.entries(input.drafts).flatMap(([key, draft]) =>
      uploadable(
        composerDraftEnvironmentId(key, input.knownEnvironmentIds, queued, draft),
        draft.attachments,
      ),
    ),
    // Sending mid-upload hands the attachment to the outbox; requesting it here keeps that
    // upload running instead of aborting it for the outbox to start over.
    ...queued.flatMap((message) =>
      input.editingQueuedMessageIds[message.messageId]
        ? []
        : uploadable(
            message.environmentId,
            message.attachments.filter(
              (attachment) => attachment.uploadedAttachmentId === undefined,
            ),
          ),
    ),
  ];
}

function withUploadedAttachment(
  message: QueuedThreadMessage,
  uploaded: DraftComposerAttachment,
): QueuedThreadMessage | null {
  const awaiting = (attachment: DraftComposerAttachment) =>
    attachment.id === uploaded.id && attachment.uploadedAttachmentId === undefined;
  if (!message.attachments.some(awaiting)) return null;
  return {
    ...message,
    attachments: message.attachments.map((attachment) =>
      awaiting(attachment) ? uploaded : attachment,
    ),
  };
}

const recordQueuedAttachmentUpload = Effect.fn("ComposerAttachments.recordQueuedUpload")(function* (
  environmentId: EnvironmentId,
  uploaded: DraftComposerAttachment,
) {
  const editing = appAtomRegistry.get(editingQueuedMessageIdsAtom);
  const holders = flattenQueuedThreadMessages(
    appAtomRegistry.get(threadOutboxManager.queuedMessagesByThreadKeyAtom),
  ).filter(
    (message) =>
      message.environmentId === environmentId &&
      !editing[message.messageId] &&
      withUploadedAttachment(message, uploaded) !== null,
  );
  yield* Effect.forEach(
    holders,
    (message) =>
      Effect.tryPromise({
        // An editor that opened meanwhile owns the message; its draft records the upload.
        try: () =>
          modifyThreadOutboxMessage(message.messageId, (current) =>
            appAtomRegistry.get(editingQueuedMessageIdsAtom)[current.messageId]
              ? null
              : withUploadedAttachment(current, uploaded),
          ),
        catch: attachmentUploadError,
      }),
    { concurrency: "unbounded", discard: true },
  );
});

// Each connected environment's session and prepared connection are read here so a scope or
// route change immediately re-syncs the upload queue.
const composerAttachmentUploadRequestsAtom = Atom.make((get) => {
  const environments = get(workspaceConnections.environmentsAtom);
  const connected = environments.filter(
    (environment) => environment.connectionState === "connected",
  );
  const operableEnvironmentIds = new Set<EnvironmentId>();
  const connections = new Map<EnvironmentId, UploadRouteConnection | null>();
  for (const { environmentId } of connected) {
    connections.set(
      environmentId,
      Option.getOrNull(get(environmentSession.preparedConnectionValueAtom(environmentId))),
    );
    if (
      sessionHasScope(
        get(environmentSession.sessionStateAtom(environmentId)),
        AuthOrchestrationOperateScope,
      )
    ) {
      operableEnvironmentIds.add(environmentId);
    }
  }
  return composerAttachmentUploadRequests({
    drafts: get(composerDraftUploadSourcesAtom),
    queuedMessagesByThreadKey: get(threadOutboxManager.queuedMessagesByThreadKeyAtom),
    editingQueuedMessageIds: get(editingQueuedMessageIdsAtom),
    knownEnvironmentIds: environments.map((environment) => environment.environmentId),
    connectedEnvironmentIds: new Set(connected.map((environment) => environment.environmentId)),
    operableEnvironmentIds,
    serverConfigs: get(environmentServerConfigsAtom),
    connections,
  });
}).pipe(Atom.withLabel("mobile:composer-attachment-upload-requests"));

/** Saves a finished upload's id on every draft and queued message holding the attachment. */
const recordComposerAttachmentUpload = Effect.fn("ComposerAttachments.recordUpload")(function* (
  request: ComposerAttachmentUploadRequest,
  uploadedId: string,
) {
  const { environmentId, attachment } = request;
  const uploaded: DraftComposerAttachment = {
    ...attachment,
    uploadedAttachmentId: uploadedId,
    uploadEnvironmentId: environmentId,
  };
  const queued = flattenQueuedThreadMessages(
    appAtomRegistry.get(threadOutboxManager.queuedMessagesByThreadKeyAtom),
  );
  const knownEnvironmentIds = appAtomRegistry
    .get(workspaceConnections.environmentsAtom)
    .map((environment) => environment.environmentId);
  let draftsChanged = false;
  for (const [key, draft] of Object.entries(appAtomRegistry.get(composerDraftsAtom))) {
    if (
      composerDraftEnvironmentId(key, knownEnvironmentIds, queued, draft) === environmentId &&
      draft.attachments.some((candidate) => candidate.id === attachment.id)
    ) {
      draftsChanged = setComposerDraftAttachmentUpload(key, uploaded) || draftsChanged;
    }
  }
  yield* recordQueuedAttachmentUpload(environmentId, uploaded);
  if (!draftsChanged) return;
  // A failed draft save only costs a re-upload after restart; the outbox saves its own references.
  yield* Effect.tryPromise({ try: () => flushComposerDrafts(), catch: attachmentUploadError }).pipe(
    Effect.catchIf(
      (error) => isComposerDraftPersistenceError(error.cause),
      (error) =>
        Effect.logWarning(
          "[composer-attachments] could not save the uploaded reference",
          error.cause,
        ),
    ),
  );
});

const keyOfRequest = (request: ComposerAttachmentUploadRequest) =>
  composerAttachmentUploadKey(request.environmentId, request.attachment.id);

let keepAwakeHeld = false;
function syncLargeUploadKeepAwake(active: boolean) {
  if (active === keepAwakeHeld) return;
  keepAwakeHeld = active;
  void import("expo-keep-awake")
    .then((keepAwake) =>
      active
        ? keepAwake.activateKeepAwakeAsync?.(LARGE_UPLOAD_KEEP_AWAKE_TAG)
        : keepAwake.deactivateKeepAwake?.(LARGE_UPLOAD_KEEP_AWAKE_TAG),
    )
    .catch(() => {});
}

/**
 * Coordinates the shared upload registry with a per-environment cap of 2 concurrent large
 * (`> 50 MiB`) uploads across both draft pre-uploads (`sync`) and outbox sends (`upload`),
 * leaving the 3rd outer concurrency permit free for `<= 50 MiB` files and ref-counting
 * `expo-keep-awake` while any large upload is active.
 */
const createComposerUploadRegistry = () => {
  let latestSyncRequests: ReadonlyArray<ComposerAttachmentUploadRequest> = [];
  type LargeWaiter = {
    readonly key: string;
    readonly onGranted: () => void;
    readonly onCancelled: () => void;
  };
  let rawStatuses: Readonly<Record<string, ComposerAttachmentUploadState>> = {};
  let latestAdmittedRequests: ReadonlyArray<ComposerAttachmentUploadRequest> = [];
  const activeLargeByEnv = new Map<EnvironmentId, Set<string>>();
  const directLargeHolderCount = new Map<string, number>();
  const deferredLargeKeys = new Set<string>();
  const largeWaitersByEnv = new Map<EnvironmentId, Array<LargeWaiter>>();
  let reconciling = false;
  let needsReconcile = false;
  let disposed = false;
  let microtaskScheduled = false;

  const scheduleReconcile = () => {
    if (disposed || microtaskScheduled) return;
    microtaskScheduled = true;
    queueMicrotask(() => {
      microtaskScheduled = false;
      if (!disposed) reconcile();
    });
  };

  const activeSetFor = (environmentId: EnvironmentId) => {
    let set = activeLargeByEnv.get(environmentId);
    if (set === undefined) {
      set = new Set<string>();
      activeLargeByEnv.set(environmentId, set);
    }
    return set;
  };

  const publishStatuses = () => {
    let merged: Record<string, ComposerAttachmentUploadState> | null = null;
    for (const key of deferredLargeKeys) {
      if (rawStatuses[key] === undefined) {
        merged ??= { ...rawStatuses };
        merged[key] = { status: "uploading", progress: 0 };
      }
    }
    const published = merged ?? rawStatuses;
    appAtomRegistry.set(composerAttachmentUploadsAtom, published);
    let anyLargeUploading = deferredLargeKeys.size > 0;
    if (!anyLargeUploading) {
      for (const keys of activeLargeByEnv.values()) {
        for (const key of keys) {
          if (published[key]?.status === "uploading") {
            anyLargeUploading = true;
            break;
          }
        }
        if (anyLargeUploading) break;
      }
    }
    syncLargeUploadKeepAwake(anyLargeUploading);
  };

  const rawRegistry = createAttachmentUploadRegistry<ComposerAttachmentUploadRequest>({
    key: keyOfRequest,
    environmentId: (request) => request.environmentId,
    concurrencyPerEnvironment: 3,
    onChange: (states) => {
      rawStatuses = states;
      publishStatuses();
      if (!reconciling) {
        scheduleReconcile();
      } else {
        needsReconcile = true;
      }
    },
    // The file stays on disk while its upload reads it, even if its draft lets go meanwhile.
    upload: ({ environmentId, attachment }, reportProgress) =>
      Effect.acquireUseRelease(
        Effect.sync(() =>
          isFileBackedComposerAttachment(attachment)
            ? retainComposerAttachmentFileForPreview(attachment)
            : undefined,
        ),
        () => uploadComposerAttachment(environmentId, attachment, reportProgress),
        (release) => Effect.sync(() => release?.()),
      ),
    onUploaded: recordComposerAttachmentUpload,
  });

  const wakeLargeWaiters = (environmentId: EnvironmentId) => {
    const waiters = largeWaitersByEnv.get(environmentId);
    if (!waiters || waiters.length === 0) return;
    const active = activeSetFor(environmentId);
    while (waiters.length > 0 && active.size < MAX_LARGE_CONCURRENT_UPLOADS_PER_ENV) {
      const next = waiters.shift()!;
      active.add(next.key);
      directLargeHolderCount.set(next.key, (directLargeHolderCount.get(next.key) ?? 0) + 1);
      next.onGranted();
    }
    if (waiters.length === 0) largeWaitersByEnv.delete(environmentId);
  };

  function reconcile(nextRequests?: ReadonlyArray<ComposerAttachmentUploadRequest>) {
    if (nextRequests !== undefined) {
      latestSyncRequests = nextRequests;
    }
    if (reconciling) {
      needsReconcile = true;
      return;
    }
    reconciling = true;
    try {
      do {
        needsReconcile = false;
        const requestedLargeKeys = new Set<string>();
        for (const req of latestSyncRequests) {
          if (isLargeFileAttachment(req.attachment)) {
            requestedLargeKeys.add(keyOfRequest(req));
          }
        }
        // Release large slots for finished, failed, or dropped draft requests.
        for (const [envId, active] of activeLargeByEnv) {
          for (const key of active) {
            if ((directLargeHolderCount.get(key) ?? 0) > 0) continue;
            const status = rawStatuses[key]?.status;
            if (!requestedLargeKeys.has(key) || status === "ready" || status === "failed") {
              active.delete(key);
            }
          }
          wakeLargeWaiters(envId);
          if (active.size === 0 && !largeWaitersByEnv.has(envId)) {
            activeLargeByEnv.delete(envId);
          }
        }

        const admitted: ComposerAttachmentUploadRequest[] = [];
        deferredLargeKeys.clear();
        for (const req of latestSyncRequests) {
          if (!isLargeFileAttachment(req.attachment)) {
            admitted.push(req);
            continue;
          }
          const key = keyOfRequest(req);
          const status = rawStatuses[key]?.status;
          const active = activeSetFor(req.environmentId);
          // Sticky: keep active transfers and settled statuses in sync without taking extra slots.
          if (status === "ready" || status === "failed" || active.has(key)) {
            admitted.push(req);
          } else if (active.size < MAX_LARGE_CONCURRENT_UPLOADS_PER_ENV) {
            active.add(key);
            admitted.push(req);
          } else {
            deferredLargeKeys.add(key);
          }
        }
        latestAdmittedRequests = admitted;
        rawRegistry.sync(admitted);
        publishStatuses();
      } while (needsReconcile);
    } finally {
      reconciling = false;
    }
  }

  const deferLargeRestart = (key: string) => {
    const withoutKey = latestAdmittedRequests.filter((req) => keyOfRequest(req) !== key);
    latestAdmittedRequests = withoutKey;
    rawRegistry.sync(withoutKey);
    rawRegistry.invalidate(key);
    reconcile();
  };

  return {
    sync: (requests: ReadonlyArray<ComposerAttachmentUploadRequest>) => {
      reconcile(requests);
    },
    status: (key: string) =>
      rawRegistry.status(key) ??
      (deferredLargeKeys.has(key) ? { status: "uploading" as const, progress: 0 } : undefined),
    retry: (key: string) => {
      const request = latestSyncRequests.find((req) => keyOfRequest(req) === key);
      if (request && isLargeFileAttachment(request.attachment)) {
        const active = activeSetFor(request.environmentId);
        if (!active.has(key)) {
          if (active.size >= MAX_LARGE_CONCURRENT_UPLOADS_PER_ENV) {
            // Unsync + invalidate so it queues in deferredLargeKeys without starting a 3rd transfer.
            deferLargeRestart(key);
            return;
          }
          active.add(key);
        }
      }
      rawRegistry.retry(key);
      reconcile();
    },
    restart: (key: string) => {
      const request = latestSyncRequests.find((req) => keyOfRequest(req) === key);
      if (request && isLargeFileAttachment(request.attachment)) {
        const active = activeSetFor(request.environmentId);
        if (!active.has(key)) {
          if (active.size >= MAX_LARGE_CONCURRENT_UPLOADS_PER_ENV) {
            deferLargeRestart(key);
            return;
          }
          active.add(key);
        }
      }
      rawRegistry.restart(key);
      reconcile();
    },
    upload: (request: ComposerAttachmentUploadRequest) => {
      if (!isLargeFileAttachment(request.attachment)) {
        return rawRegistry.upload(request);
      }
      const key = keyOfRequest(request);
      const envId = request.environmentId;
      return Effect.suspend(() => {
        if (disposed) {
          return Effect.fail(attachmentUploadError(new Error("Upload cancelled.")));
        }
        let owned = false;
        return Effect.uninterruptibleMask((restore) =>
          Effect.gen(function* () {
            yield* restore(
              Effect.callback<void, ReturnType<typeof attachmentUploadError>>((resume) => {
                if (disposed) {
                  resume(Effect.fail(attachmentUploadError(new Error("Upload cancelled."))));
                  return;
                }
                // Reuse an already-finished upload without holding a large slot.
                if (rawRegistry.status(key)?.status === "ready") {
                  resume(Effect.void);
                  return;
                }
                const active = activeSetFor(envId);
                // Joining an already-admitted draft upload shares the same single slot.
                if (active.has(key) || active.size < MAX_LARGE_CONCURRENT_UPLOADS_PER_ENV) {
                  active.add(key);
                  directLargeHolderCount.set(key, (directLargeHolderCount.get(key) ?? 0) + 1);
                  owned = true;
                  publishStatuses();
                  resume(Effect.void);
                  return;
                }
                let settledWaiter = false;
                const waiter: LargeWaiter = {
                  key,
                  onGranted: () => {
                    if (settledWaiter) return;
                    settledWaiter = true;
                    owned = true;
                    publishStatuses();
                    resume(Effect.void);
                  },
                  onCancelled: () => {
                    if (settledWaiter) return;
                    settledWaiter = true;
                    resume(Effect.fail(attachmentUploadError(new Error("Upload cancelled."))));
                  },
                };
                const waiters = largeWaitersByEnv.get(envId) ?? [];
                waiters.push(waiter);
                largeWaitersByEnv.set(envId, waiters);
                return Effect.sync(() => {
                  if (settledWaiter) return;
                  settledWaiter = true;
                  const list = largeWaitersByEnv.get(envId);
                  if (!list) return;
                  const index = list.indexOf(waiter);
                  if (index !== -1) list.splice(index, 1);
                  if (list.length === 0) largeWaitersByEnv.delete(envId);
                });
              }),
            );
            return yield* restore(rawRegistry.upload(request));
          }),
        ).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              if (!owned) return;
              owned = false;
              const nextCount = (directLargeHolderCount.get(key) ?? 1) - 1;
              if (nextCount > 0) {
                directLargeHolderCount.set(key, nextCount);
              } else {
                directLargeHolderCount.delete(key);
              }
              if (!disposed) reconcile();
            }),
          ),
        );
      });
    },
    settled: async () => {
      while (true) {
        await rawRegistry.settled();
        await Promise.resolve();
        if (!disposed) reconcile();
        if (disposed || (deferredLargeKeys.size === 0 && largeWaitersByEnv.size === 0)) {
          await rawRegistry.settled();
          break;
        }
      }
    },
    dispose: () => {
      disposed = true;
      const pendingWaiters: Array<LargeWaiter> = [];
      for (const waiters of largeWaitersByEnv.values()) {
        for (const waiter of waiters) pendingWaiters.push(waiter);
      }
      largeWaitersByEnv.clear();
      latestSyncRequests = [];
      latestAdmittedRequests = [];
      deferredLargeKeys.clear();
      activeLargeByEnv.clear();
      directLargeHolderCount.clear();
      syncLargeUploadKeepAwake(false);
      rawRegistry.dispose();
      for (const waiter of pendingWaiters) {
        waiter.onCancelled();
      }
    },
  };
};

function composerAttachmentUploads() {
  uploadQueue ??= createComposerUploadRegistry();
  return uploadQueue;
}

/** Every send uploads through here, so it joins the composer's upload of the same attachment. */
export const uploadComposerAttachmentShared = Effect.fn("ComposerAttachments.uploadForSend")(
  function* (environmentId: EnvironmentId, attachment: DraftComposerAttachment) {
    const uploads = composerAttachmentUploads();
    const request = { environmentId, attachment };
    const key = composerAttachmentUploadKey(environmentId, attachment.id);
    // An upload that finished earlier can outlive the server's pending-upload sweep.
    const finishedEarlier = uploads.status(key)?.status === "ready";
    const uploadedId = yield* uploads.upload(request);
    if (!finishedEarlier) return uploadedId;
    const verification = yield* verifyPersistedAttachmentUpload({
      registry: appAtomRegistry,
      createAssetUrl: assetEnvironment.createUrl,
      environmentId,
      attachmentId: uploadedId,
    });
    if (verification.status === "verified") return uploadedId;
    if (verification.status === "failed") return yield* attachmentUploadError(verification.error);
    // Starting over verifies the saved id again and uploads the bytes when it is gone.
    uploads.restart(key);
    return yield* uploads.upload(request);
  },
);

/**
 * Uploads draft and queued attachments to their environment as soon as it is connected and
 * operable. The queue follows the requests atom for its whole lifetime.
 */
export function createComposerAttachmentUploadWorker(
  requestsAtom: Atom.Atom<
    ReadonlyArray<ComposerAttachmentUploadRequest>
  > = composerAttachmentUploadRequestsAtom,
) {
  ensureComposerDraftsLoaded();
  const queue = composerAttachmentUploads();
  const unsubscribe = appAtomRegistry.subscribe(requestsAtom, (requests) => queue.sync(requests), {
    immediate: true,
  });
  return {
    queue,
    dispose: () => {
      unsubscribe();
      queue.dispose();
      if (uploadQueue === queue) uploadQueue = null;
    },
  };
}

export function installComposerAttachmentUploads(): () => void {
  return createComposerAttachmentUploadWorker().dispose;
}
