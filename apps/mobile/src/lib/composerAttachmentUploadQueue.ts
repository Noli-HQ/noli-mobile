import { EnvironmentId } from "@noli/contracts/baseSchemas";
import type { ServerConfig } from "@noli/contracts/server";
import { fileAttachmentTooLargeMessage } from "@noli/client-runtime/state/attachments";
import type { AttachmentUploadStatus } from "@noli/client-runtime/state/attachment-uploads";
import { msg } from "gt-react-native";
import { m, type MessageResolver } from "../i18n/messages";

import { parseLegacyNewTaskDraftKey } from "../state/new-task-draft-key";
import type { DraftComposerAttachment } from "./composerImages";
import {
  resolveFileAttachmentUploadLimit,
  type UploadRouteConnection,
} from "./fileAttachmentUploadLimit";

export interface ComposerAttachmentUploadRequest {
  readonly environmentId: EnvironmentId;
  readonly attachment: DraftComposerAttachment;
}

export type ComposerAttachmentUploadState = AttachmentUploadStatus;

export function composerAttachmentUploadKey(
  environmentId: EnvironmentId,
  attachmentId: string,
): string {
  return `${environmentId}:${attachmentId}`;
}

/** Environment and thread ids may both contain colons, so a thread draft key resolves to the longest known environment it starts with. */
export function composerDraftEnvironmentId(
  draftKey: string,
  environmentIds: Iterable<EnvironmentId>,
  queuedMessages: ReadonlyArray<{
    readonly messageId: string;
    readonly environmentId: EnvironmentId;
  }>,
  draft?: { readonly project?: { readonly environmentId: EnvironmentId } },
): EnvironmentId | null {
  if (draftKey.startsWith("pending-task:")) {
    return (
      queuedMessages.find((message) => `pending-task:${message.messageId}` === draftKey)
        ?.environmentId ?? null
    );
  }
  if (draftKey.startsWith("new-task:")) {
    if (draft?.project) {
      return draft.project.environmentId;
    }
    const legacy = parseLegacyNewTaskDraftKey(draftKey);
    return legacy === null ? null : EnvironmentId.make(legacy.environmentId);
  }
  let match: EnvironmentId | null = null;
  for (const environmentId of environmentIds) {
    if (
      draftKey.startsWith(`${environmentId}:`) &&
      (match === null || environmentId.length > match.length)
    ) {
      match = environmentId;
    }
  }
  return match;
}

type UploadServerConfig = {
  readonly environment: {
    readonly capabilities: Pick<ServerConfig["environment"]["capabilities"], "fileAttachments">;
  };
};

function isAlreadyUploadedToEnvironment(
  attachment: DraftComposerAttachment,
  environmentId: EnvironmentId,
): boolean {
  return (
    attachment.uploadedAttachmentId !== undefined &&
    attachment.uploadEnvironmentId === environmentId
  );
}

export function canUploadComposerAttachment(
  attachment: DraftComposerAttachment,
  config: UploadServerConfig | null | undefined,
  connection: UploadRouteConnection | null,
): boolean {
  const capabilities = config?.environment.capabilities;
  if (capabilities === undefined) return false;
  if (attachment.type === "image") return true;
  const limit = resolveFileAttachmentUploadLimit(capabilities, connection);
  switch (limit.status) {
    case "unsupported":
      return false;
    case "unknown-route":
      return attachment.sizeBytes <= limit.baseMaxBytes;
    case "ready":
      return attachment.sizeBytes <= limit.maxBytes;
  }
}

/** Render callers pass `useMessages()` so the reason follows a language switch. */
export function composerAttachmentUploadBlockReason(
  input: {
    readonly environmentId: EnvironmentId;
    readonly attachments: ReadonlyArray<DraftComposerAttachment>;
    readonly connected: boolean;
    readonly serverConfig: UploadServerConfig | null;
    readonly connection: UploadRouteConnection | null;
    readonly states: Readonly<Record<string, ComposerAttachmentUploadState>>;
  },
  resolve: MessageResolver = m,
): string | null {
  if (!input.connected) return null;
  for (const attachment of input.attachments) {
    if (canUploadComposerAttachment(attachment, input.serverConfig, input.connection)) {
      const state = input.states[composerAttachmentUploadKey(input.environmentId, attachment.id)];
      if (state?.status === "failed") return resolve(msg("Retry or remove the failed attachment"));
      continue;
    }
    if (
      attachment.type !== "file" ||
      input.serverConfig === null ||
      isAlreadyUploadedToEnvironment(attachment, input.environmentId)
    ) {
      continue;
    }
    const limit = resolveFileAttachmentUploadLimit(
      input.serverConfig.environment.capabilities,
      input.connection,
    );
    if (limit.status === "unsupported") {
      return resolve(msg("This server does not support file attachments."));
    }
    if (limit.status === "unknown-route" && attachment.sizeBytes > limit.advertisedMaxBytes) {
      return fileAttachmentTooLargeMessage(attachment.name, limit.advertisedMaxBytes, resolve);
    }
    if (limit.status === "ready" && attachment.sizeBytes > limit.maxBytes) {
      return fileAttachmentTooLargeMessage(attachment.name, limit.maxBytes, resolve);
    }
  }
  return null;
}

export function composerAttachmentsStillUploading(input: {
  readonly environmentId: EnvironmentId;
  readonly attachments: ReadonlyArray<DraftComposerAttachment>;
  readonly serverConfig: UploadServerConfig | null;
  readonly connection: UploadRouteConnection | null;
  readonly states: Readonly<Record<string, ComposerAttachmentUploadState>>;
}): boolean {
  return input.attachments.some((attachment) => {
    if (canUploadComposerAttachment(attachment, input.serverConfig, input.connection)) {
      const state = input.states[composerAttachmentUploadKey(input.environmentId, attachment.id)];
      return state?.status !== "ready" && state?.status !== "failed";
    }
    if (
      attachment.type !== "file" ||
      input.serverConfig === null ||
      isAlreadyUploadedToEnvironment(attachment, input.environmentId)
    ) {
      return false;
    }
    const limit = resolveFileAttachmentUploadLimit(
      input.serverConfig.environment.capabilities,
      input.connection,
    );
    return (
      limit.status === "unknown-route" &&
      attachment.sizeBytes > limit.baseMaxBytes &&
      attachment.sizeBytes <= limit.advertisedMaxBytes
    );
  });
}
