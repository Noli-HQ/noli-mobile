import { CommandId, EnvironmentId, MessageId, ThreadId } from "@noli/contracts/baseSchemas";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import { afterEach, beforeEach, vi } from "vite-plus/test";

type UploadOptions = {
  signal: AbortSignal;
  onProgress?: (progress: { bytesSent: number; totalBytes: number }) => void;
};
type DraftFault = "decode" | "read" | "write" | null;

const native = vi.hoisted(() => ({
  files: new Map<string, Uint8Array>(),
  server: new Map<string, Uint8Array | null>(),
  deleted: [] as string[],
  fault: null as DraftFault,
  canOperate: true,
  nextId: 0,
  nextUuid: 0,
  remove: Symbol("remove"),
  activateKeepAwake: vi.fn(async () => undefined),
  deactivateKeepAwake: vi.fn(async () => undefined),
  transfer:
    vi.fn<(uri: string, url: string, options: UploadOptions) => Promise<{ status: number }>>(),
}));

vi.mock("react-native", () => ({ Alert: { alert: vi.fn() } }));
vi.mock("expo-keep-awake", () => ({
  activateKeepAwakeAsync: native.activateKeepAwake,
  deactivateKeepAwake: native.deactivateKeepAwake,
}));
vi.mock("@effect/atom-react", () => ({
  useAtomValue: (atom: Parameters<typeof appAtomRegistry.get>[0]) => appAtomRegistry.get(atom),
}));
vi.mock("expo-file-system", () => {
  const uriOf = (parent: string | { uri: string }) =>
    typeof parent === "string" ? parent : parent.uri;
  class Directory {
    readonly uri: string;
    constructor(parent: string | { uri: string }, name?: string) {
      this.uri = [uriOf(parent), name].filter(Boolean).join("/");
    }
    create() {}
    list() {
      return [...native.files.keys()]
        .filter((uri) => uri.startsWith(`${this.uri}/`))
        .map((uri) => new File(uri));
    }
  }
  class File {
    readonly uri: string;
    readonly name: string;
    readonly parentDirectory: Directory;
    constructor(parent: string | { uri: string }, name?: string) {
      this.uri = [uriOf(parent), name].filter(Boolean).join("/");
      this.name = this.uri.split("/").at(-1)!;
      this.parentDirectory = new Directory(this.uri.slice(0, this.uri.lastIndexOf("/")));
    }
    get exists() {
      return native.files.has(this.uri);
    }
    create() {
      native.files.set(this.uri, new Uint8Array());
    }
    async text() {
      if (native.fault === "read" && this.uri.endsWith("/composer-drafts/drafts.json")) {
        throw new Error("EACCES: drafts.json");
      }
      return Buffer.from(native.files.get(this.uri)!).toString("utf8");
    }
    write(value: string, options?: { encoding?: string }) {
      if (native.fault === "write" && this.uri.includes("/composer-drafts/")) {
        throw new Error("ENOSPC");
      }
      native.files.set(
        this.uri,
        Buffer.from(value, options?.encoding === "base64" ? "base64" : "utf8"),
      );
    }
    moveSync(destination: File) {
      native.files.set(destination.uri, native.files.get(this.uri)!);
      native.files.delete(this.uri);
    }
    delete() {
      native.files.delete(this.uri);
    }
    upload(url: string, options: UploadOptions) {
      return native.transfer(this.uri, url, options);
    }
    open() {
      return { close() {} };
    }
  }
  return {
    Directory,
    File,
    FileMode: { ReadOnly: "r" },
    Paths: { document: new Directory("file:///documents"), cache: new Directory("file:///cache") },
    UploadType: { BINARY_CONTENT: 0 },
  };
});
vi.mock("../lib/uuid", () => ({
  uuidv4: () => `upload-${++native.nextUuid}`,
}));
vi.mock("../features/sharing/incoming-share-storage", () => ({
  loadIncomingShareDrafts: async () => [],
}));
vi.mock("./entities", () => ({
  useProjects: () => [],
  useServerConfigs: () => new Map([["environment-1", config]]),
  useThreadShells: () => [],
  useVisibleThreadShells: () => [],
}));
vi.mock("./projects", () => ({ environmentProjects: {} }));
vi.mock("./workspace", async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    workspaceConnections: { environmentsAtom: Atom.make([{ environmentId: "environment-1" }]) },
  };
});
vi.mock("./server", async () => {
  const { Atom } = await import("effect/reactivity");
  return { serverEnvironment: { configValueAtom: Atom.family(() => Atom.make(null)) } };
});
vi.mock("./git", () => ({ gitEnvironment: {} }));
vi.mock("./threads", () => ({ threadEnvironment: {} }));
vi.mock("./orchestration", () => ({ orchestrationEnvironment: {} }));
vi.mock("./use-atom-command", () => ({ useAtomCommand: () => async () => undefined }));
vi.mock("./session", async () => {
  const { Atom } = await import("effect/reactivity");
  const Option = await import("effect/Option");
  return {
    readEnvironmentScope: () => native.canOperate,
    useEnvironmentsWithScope: () => new Set(["environment-1"]),
    environmentSession: {
      preparedConnectionValueAtom: Atom.family(() =>
        Atom.make(Option.some({ httpBaseUrl: "https://environment.example/" })),
      ),
    },
  };
});
vi.mock("./attachments", async () => {
  const Effect = await import("effect/Effect");
  return {
    attachmentEnvironment: {
      createUploadUrl: {
        run: () =>
          Effect.sync(() => {
            const id = `pending-${++native.nextId}`;
            native.server.set(id, null);
            return { attachmentId: id, relativeUrl: `/upload/${id}`, expiresAt: 1 };
          }),
      },
      remove: native.remove,
    },
  };
});
vi.mock("./assets", () => ({ assetEnvironment: { createUrl: (input: unknown) => input } }));
vi.mock("@noli/client-runtime/state/runtime", async (importOriginal) => {
  const Effect = await import("effect/Effect");
  return {
    ...(await importOriginal<typeof import("@noli/client-runtime/state/runtime")>()),
    createEnvironmentRpcCommand: () => Symbol("rpc-command"),
    awaitAtomResult: (
      _registry: unknown,
      query: { input: { resource: { attachmentId: string } } },
    ) =>
      Effect.suspend(() =>
        native.server.get(query.input.resource.attachmentId)
          ? Effect.succeed({})
          : Effect.fail({ _tag: "AssetAttachmentNotFoundError" }),
      ),
    runAtomCommand: async (
      _registry: unknown,
      command: unknown,
      target: { input: { attachmentId?: string } },
    ) => {
      if (command === native.remove && target.input.attachmentId) {
        native.deleted.push(target.input.attachmentId);
        native.server.delete(target.input.attachmentId);
        return { _tag: "Success", value: undefined };
      }
      throw new Error("Unexpected RPC command");
    },
  };
});
vi.mock("./use-thread-outbox", async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    editingQueuedMessageIdsAtom: Atom.make<Record<string, boolean>>({}).pipe(Atom.keepAlive),
    dispatchingQueuedMessageIdsAtom: Atom.make<Record<string, true>>({}).pipe(Atom.keepAlive),
    useThreadOutboxMessages: () =>
      appAtomRegistry.get(threadOutboxManager.queuedMessagesByThreadKeyAtom),
    retryingQueuedMessageIdsAtom: Atom.make({}).pipe(Atom.keepAlive),
    threadOutboxShellStatusesAtom: Atom.make(new Map()),
  };
});

import {
  composerAttachmentUploadBlockReason,
  composerAttachmentUploadKey,
} from "../lib/composerAttachmentUploadQueue";
import type { DraftComposerAttachment } from "../lib/composerImages";
import * as Atom from "effect/reactivity/Atom";
import { appAtomRegistry } from "./atom-registry";
import {
  composerAttachmentUploadRequests,
  composerAttachmentUploadsAtom,
  createComposerAttachmentUploadWorker,
  hasActiveLargeComposerUpload,
  uploadComposerAttachmentShared,
} from "./composer-attachment-uploads";
import { composerStripAttachments } from "../lib/composerImages";
import { setComposerAttachmentStoreForTests } from "../lib/composerAttachmentStore";
import {
  enqueueThreadOutboxMessage,
  flattenQueuedThreadMessages,
  flushThreadOutbox,
  threadOutboxManager,
} from "./thread-outbox";
import type { QueuedThreadMessage } from "./thread-outbox-model";
import * as drafts from "./use-composer-drafts";
import { memoryDocuments, setProtectedDocumentsForTests } from "../persistence/protected-documents";
import { prepareQueuedMessageAttachments } from "./threadOutboxDelivery";
import { setPurgedCacheDirectoryForTests } from "../lib/purgedCacheFiles";

setPurgedCacheDirectoryForTests("file:///cache");

const environmentId = EnvironmentId.make("environment-1");
const draftKey = "environment-1:thread-1";
const draftsUri = "file:///documents/composer-drafts/drafts.json";

// Drafts are protected documents now; this keeps them where the test reads them, with its faults.
const documentUri = (name: string) => `file:///documents/${name}`;
setProtectedDocumentsForTests({
  ...memoryDocuments(),
  read: async (name) => {
    if (native.fault === "read" && name === "composer-drafts/drafts.json") {
      throw new Error("EACCES: drafts.json");
    }
    const bytes = native.files.get(documentUri(name));
    return bytes === undefined ? null : Buffer.from(bytes).toString("utf8");
  },
  write: async (name, payload) => {
    if (native.fault === "write" && name.startsWith("composer-drafts/")) {
      throw new Error("ENOSPC");
    }
    native.files.set(documentUri(name), Buffer.from(payload));
  },
  remove: async (name) => {
    native.files.delete(documentUri(name));
  },
  list: async (prefix) =>
    [...native.files.keys()]
      .filter((uri) => uri.startsWith(documentUri(prefix)))
      .sort()
      .map((uri) => ({
        name: uri.slice(documentUri("").length),
        payload: Buffer.from(native.files.get(uri)!).toString("utf8"),
      })),
});
const config = { environment: { capabilities: {} } };
const image: DraftComposerAttachment = {
  id: "image-1",
  type: "image",
  name: "photo.png",
  mimeType: "image/png",
  sizeBytes: 3,
  dataUrl: "data:image/png;base64,YWJj",
  previewUri: "data:image/png;base64,YWJj",
};
let disposeWorker: (() => void) | undefined;

const requestsAtom = Atom.make((get) =>
  composerAttachmentUploadRequests({
    drafts: get(drafts.composerDraftUploadSourcesAtom),
    queuedMessagesByThreadKey: get(threadOutboxManager.queuedMessagesByThreadKeyAtom),
    editingQueuedMessageIds: {},
    knownEnvironmentIds: [environmentId],
    connectedEnvironmentIds: new Set([environmentId]),
    operableEnvironmentIds: new Set([environmentId]),
    serverConfigs: new Map([[environmentId, config]]),
  }),
);

function worker() {
  const { queue, dispose } = createComposerAttachmentUploadWorker(requestsAtom);
  disposeWorker = dispose;
  return queue;
}

function sendInput() {
  return {
    environmentId,
    attachments: drafts.getComposerDraftSnapshot(draftKey).attachments,
    connected: true,
    serverConfig: config,
    connection: null,
    states: appAtomRegistry.get(composerAttachmentUploadsAtom),
  };
}

function queuedMessage(): QueuedThreadMessage {
  return {
    environmentId,
    threadId: ThreadId.make("thread-1"),
    messageId: MessageId.make("message-1"),
    commandId: CommandId.make("command-1"),
    text: "Look at this",
    attachments: drafts.getComposerDraftSnapshot(draftKey).attachments,
    createdAt: "2026-10-17T00:00:00.000Z",
  };
}

beforeEach(async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  native.files.clear();
  native.server.clear();
  native.deleted.length = 0;
  native.fault = null;
  native.canOperate = true;
  native.nextId = 0;
  native.nextUuid = 0;
  native.files.set(draftsUri, Buffer.from('{"schemaVersion":1,"drafts":{}}'));
  drafts.resetComposerDraftsLoadState();
  appAtomRegistry.set(drafts.composerDraftsAtom, {
    [draftKey]: { text: "Look at this", attachments: [image] },
  });
  appAtomRegistry.set(threadOutboxManager.queuedMessagesByThreadKeyAtom, {});
  await drafts.flushComposerDrafts();
  await threadOutboxManager.load();
  native.transfer.mockReset();
  native.activateKeepAwake.mockClear();
  native.deactivateKeepAwake.mockClear();
  native.transfer.mockImplementation(async (uri, url, options) => {
    const bytes = native.files.get(uri)!;
    options.onProgress?.({ bytesSent: bytes.length, totalBytes: bytes.length });
    native.server.set(url.split("/").at(-1)!, bytes);
    return { status: 204 };
  });
});

afterEach(async () => {
  disposeWorker?.();
  disposeWorker = undefined;
  native.fault = null;
  native.files.set(draftsUri, Buffer.from('{"schemaVersion":1,"drafts":{}}'));
  drafts.resetComposerDraftsLoadState();
  await drafts.flushComposerDrafts();
  await flushThreadOutbox();
  vi.restoreAllMocks();
});

function uploadState() {
  return appAtomRegistry.get(composerAttachmentUploadsAtom)[
    composerAttachmentUploadKey(environmentId, image.id)
  ];
}

it.effect("uploads again at send time when the server swept a finished upload", () =>
  Effect.gen(function* () {
    const queue = worker();
    yield* Effect.promise(() => queue.settled());
    expect(uploadState()).toEqual({ status: "ready" });
    // The server sweeps pending uploads nothing claimed, here while the draft sat unsent.
    native.server.delete("pending-1");

    const message = queuedMessage();
    yield* Effect.promise(() => enqueueThreadOutboxMessage(message));
    const prepared = yield* prepareQueuedMessageAttachments(message);
    expect(prepared.status).toBe("ready");
    if (prepared.status !== "ready") throw new Error("Outbox preparation abandoned");
    expect(prepared.prepared.pendingAttachmentIds).toEqual(["pending-2"]);
    expect(native.transfer).toHaveBeenCalledTimes(2);
  }),
);

it("keeps an upload running when its message is sent mid-upload and records it on the message", async () => {
  const transferStarted = Promise.withResolvers<void>();
  const finishTransfer = Promise.withResolvers<{ status: number }>();
  native.transfer.mockImplementationOnce(async (uri, url) => {
    native.server.set(url.split("/").at(-1)!, native.files.get(uri)!);
    transferStarted.resolve();
    return finishTransfer.promise;
  });
  const queue = worker();
  await transferStarted.promise;

  // Send enqueues the message, then clears the draft that owned the upload.
  await enqueueThreadOutboxMessage(queuedMessage());
  drafts.clearComposerDraftContent(draftKey, { deferAttachmentCleanup: true });
  finishTransfer.resolve({ status: 204 });
  await queue.settled();

  expect(native.transfer).toHaveBeenCalledOnce();
  expect(native.deleted).toEqual([]);
  const [queued] = flattenQueuedThreadMessages(
    appAtomRegistry.get(threadOutboxManager.queuedMessagesByThreadKeyAtom),
  );
  expect(queued?.attachments[0]?.uploadedAttachmentId).toBe("pending-1");
});

it.each(["http", "permission"] as const)(
  "keeps a real %s upload failure blocking Send",
  async (failure) => {
    if (failure === "http") native.transfer.mockResolvedValueOnce({ status: 503 });
    if (failure === "permission") native.canOperate = false;
    const queue = worker();
    await queue.settled();
    expect(composerAttachmentUploadBlockReason(sendInput())).toBe(
      "Retry or remove the failed attachment",
    );
    expect([...native.server.values()]).toEqual([]);
  },
);

it("uploads draft attachments for threads whose ids contain colons", () => {
  const keys = [
    "environment-1:thread-1",
    "environment-1:thread:mcp:namespace:key:0",
    "environment-1:command-1:fork",
    "environment-1:thread-1~queued-edit~run:1",
  ];
  const requests = composerAttachmentUploadRequests({
    drafts: Object.fromEntries(keys.map((key) => [key, { attachments: [{ ...image, id: key }] }])),
    queuedMessagesByThreadKey: {},
    editingQueuedMessageIds: {},
    knownEnvironmentIds: [environmentId],
    connectedEnvironmentIds: new Set([environmentId]),
    operableEnvironmentIds: new Set([environmentId]),
    serverConfigs: new Map([[environmentId, config]]),
  });
  expect(requests.map((request) => [request.attachment.id, request.environmentId])).toEqual(
    keys.map((key) => [key, environmentId]),
  );
});

it.effect(
  "caps large (>50 MiB) uploads at 2 concurrent without starving small files, shares slots on outbox join, and ref-counts keep-awake",
  () =>
    Effect.gen(function* () {
      const { BearerConnectionTarget } = yield* Effect.promise(
        () => import("@noli/client-runtime/connection"),
      );
      setComposerAttachmentStoreForTests({
        directory: () => ({ root: "file:///documents", name: "noli-composer-attachments" }),
        seal: async () => {},
        acquire: async () => null,
        remove: async () => {},
      });
      try {
        const LARGE = 100 * 1024 * 1024;
        const TWO_GIB = 2 * 1024 * 1024 * 1024;
        const directConn = {
          target: new BearerConnectionTarget({
            environmentId,
            connectionId: "mesh-1",
            label: "Studio",
          }),
          httpBaseUrl: "http://127.0.0.1:4321",
        };
        const directConfig = {
          environment: { capabilities: { fileAttachments: { maxUploadBytes: TWO_GIB } } },
        };
        const mkFile = (id: string, name: string, sizeBytes: number): DraftComposerAttachment => {
          const uri = `file:///documents/${id}`;
          native.files.set(uri, new Uint8Array([1, 2, 3]));
          return {
            id,
            type: "file",
            name,
            mimeType: "application/zip",
            sizeBytes,
            fileUri: uri,
          };
        };
        const large1 = mkFile("large-1", "a.zip", LARGE);
        const large2 = mkFile("large-2", "b.zip", LARGE);
        const large3 = mkFile("large-3", "c.zip", LARGE);
        const small1 = mkFile("small-1", "note.txt", 1024);

        const started: string[] = [];
        const gates = new Map<string, PromiseWithResolvers<{ status: number }>>();
        native.transfer.mockImplementation(async (uri, url) => {
          const id = uri.split("/").at(-1)!;
          started.push(id);
          const gate = Promise.withResolvers<{ status: number }>();
          gates.set(id, gate);
          const res = await gate.promise;
          native.server.set(url.split("/").at(-1)!, native.files.get(uri)!);
          return res;
        });

        appAtomRegistry.set(drafts.composerDraftsAtom, {
          [draftKey]: { text: "", attachments: [large1, large2, large3, small1] },
        });
        yield* Effect.promise(() => drafts.flushComposerDrafts());
        const directRequestsAtom = Atom.make((get) =>
          composerAttachmentUploadRequests({
            drafts: get(drafts.composerDraftUploadSourcesAtom),
            queuedMessagesByThreadKey: {},
            editingQueuedMessageIds: {},
            knownEnvironmentIds: [environmentId],
            connectedEnvironmentIds: new Set([environmentId]),
            operableEnvironmentIds: new Set([environmentId]),
            serverConfigs: new Map([[environmentId, directConfig]]),
            connections: new Map([[environmentId, directConn]]),
          }),
        );

        const { queue, dispose } = createComposerAttachmentUploadWorker(directRequestsAtom);
        disposeWorker = dispose;
        yield* Effect.promise(() => vi.waitFor(() => expect(started).toContain("small-1")));

        // Exactly 2 large files started, 3rd large file deferred, and small-1 ran immediately on the 3rd slot!
        expect(started.filter((id) => id.startsWith("large-"))).toEqual(["large-1", "large-2"]);
        expect(started).toContain("small-1");
        expect(native.activateKeepAwake).toHaveBeenCalledWith("noli-large-attachment-upload");

        // Non-media 100 MiB .zip is excluded from stripAttachments, yet hasActiveLargeComposerUpload is true!
        const states = appAtomRegistry.get(composerAttachmentUploadsAtom);
        expect(
          composerStripAttachments(
            [large1],
            (att) => states[composerAttachmentUploadKey(environmentId, att.id)],
          ),
        ).toEqual([]);
        expect(hasActiveLargeComposerUpload(environmentId, [large1], states)).toBe(true);
        expect(hasActiveLargeComposerUpload(environmentId, [large3], states)).toBe(true);

        // Joining large-1 via outbox shared upload uses the same single slot (does not launch large-3).
        const joinedFiber = yield* Effect.forkChild(
          uploadComposerAttachmentShared(environmentId, large1),
        );
        expect(started.filter((id) => id.startsWith("large-"))).toEqual(["large-1", "large-2"]);

        // Complete small-1 and large-1 -> large-3 now starts!
        gates.get("small-1")!.resolve({ status: 204 });
        gates.get("large-1")!.resolve({ status: 204 });
        yield* Fiber.join(joinedFiber);
        yield* Effect.promise(() => vi.waitFor(() => expect(started).toContain("large-3")));

        // Finish remaining large uploads -> keep-awake deactivates and notice hides.
        gates.get("large-2")!.resolve({ status: 204 });
        gates.get("large-3")!.resolve({ status: 204 });
        yield* Effect.promise(() => queue.settled());
        yield* Effect.promise(() =>
          vi.waitFor(() =>
            expect(native.deactivateKeepAwake).toHaveBeenCalledWith("noli-large-attachment-upload"),
          ),
        );
        expect(
          hasActiveLargeComposerUpload(
            environmentId,
            [large1, large2, large3],
            appAtomRegistry.get(composerAttachmentUploadsAtom),
          ),
        ).toBe(false);
      } finally {
        setComposerAttachmentStoreForTests(undefined);
      }
    }),
);

it.effect(
  "interrupts waiting 3rd large outbox uploads promptly, cancels waiters on dispose, and defers large retry without exceeding 2 concurrent",
  () =>
    Effect.gen(function* () {
      const { BearerConnectionTarget } = yield* Effect.promise(
        () => import("@noli/client-runtime/connection"),
      );
      setComposerAttachmentStoreForTests({
        directory: () => ({ root: "file:///documents", name: "noli-composer-attachments" }),
        seal: async () => {},
        acquire: async () => null,
        remove: async () => {},
      });
      try {
        const LARGE = 100 * 1024 * 1024;
        const TWO_GIB = 2 * 1024 * 1024 * 1024;
        const directConn = {
          target: new BearerConnectionTarget({
            environmentId,
            connectionId: "mesh-1",
            label: "Studio",
          }),
          httpBaseUrl: "http://127.0.0.1:4321",
        };
        const directConfig = {
          environment: { capabilities: { fileAttachments: { maxUploadBytes: TWO_GIB } } },
        };
        const mkFile = (id: string): DraftComposerAttachment => {
          const uri = `file:///documents/${id}`;
          native.files.set(uri, new Uint8Array([1, 2, 3]));
          return {
            id,
            type: "file",
            name: `${id}.zip`,
            mimeType: "application/zip",
            sizeBytes: LARGE,
            fileUri: uri,
          };
        };
        const large1 = mkFile("int-large-1");
        const large2 = mkFile("int-large-2");
        const large3 = mkFile("int-large-3");
        const large4 = mkFile("int-large-4");

        const started: string[] = [];
        const gates = new Map<string, PromiseWithResolvers<{ status: number }>>();
        let failFirstLarge1 = true;
        native.transfer.mockImplementation(async (uri, url) => {
          const id = uri.split("/").at(-1)!;
          started.push(id);
          if (id === "int-large-1" && failFirstLarge1) {
            failFirstLarge1 = false;
            return { status: 503 };
          }
          const gate = Promise.withResolvers<{ status: number }>();
          gates.set(id, gate);
          const res = await gate.promise;
          native.server.set(url.split("/").at(-1)!, native.files.get(uri)!);
          return res;
        });

        appAtomRegistry.set(drafts.composerDraftsAtom, {
          [draftKey]: { text: "", attachments: [large1, large2, large3] },
        });
        yield* Effect.promise(() => drafts.flushComposerDrafts());
        const directRequestsAtom = Atom.make((get) =>
          composerAttachmentUploadRequests({
            drafts: get(drafts.composerDraftUploadSourcesAtom),
            queuedMessagesByThreadKey: {},
            editingQueuedMessageIds: {},
            knownEnvironmentIds: [environmentId],
            connectedEnvironmentIds: new Set([environmentId]),
            operableEnvironmentIds: new Set([environmentId]),
            serverConfigs: new Map([[environmentId, directConfig]]),
            connections: new Map([[environmentId, directConn]]),
          }),
        );

        const { queue, dispose } = createComposerAttachmentUploadWorker(directRequestsAtom);
        disposeWorker = dispose;
        // large1 fails immediately, releasing its slot so large2 and large3 occupy the 2 active slots.
        yield* Effect.promise(() =>
          vi.waitFor(() => {
            expect(started).toContain("int-large-2");
            expect(started).toContain("int-large-3");
          }),
        );
        const key1 = composerAttachmentUploadKey(environmentId, large1.id);
        expect(queue.status(key1)?.status).toBe("failed");

        // Retrying large1 while large2 & large3 hold both permits must NOT launch a 3rd transfer!
        const startsBeforeRetry = started.length;
        queue.retry(key1);
        expect(started.length).toBe(startsBeforeRetry);
        expect(queue.status(key1)?.status).toBe("uploading");

        // A 3rd direct outbox upload waiting for a permit is interrupted immediately (no hang!).
        const waitingFiber = yield* Effect.forkChild(
          uploadComposerAttachmentShared(environmentId, large4),
        );
        yield* Effect.yieldNow;
        yield* Fiber.interrupt(waitingFiber);

        // Another waiting outbox upload receives cancellation error cleanly when dispose() runs.
        const disposeWaiter = yield* Effect.forkChild(
          Effect.result(uploadComposerAttachmentShared(environmentId, large4)),
        );
        yield* Effect.yieldNow;
        dispose();
        disposeWorker = undefined;
        const disposedResult = yield* Fiber.join(disposeWaiter);
        expect(disposedResult._tag).toBe("Failure");
      } finally {
        setComposerAttachmentStoreForTests(undefined);
      }
    }),
);
