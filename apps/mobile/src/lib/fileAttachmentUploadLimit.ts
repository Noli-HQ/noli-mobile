import { isDirectUploadConnection, type PreparedConnection } from "@noli/client-runtime/connection";
import {
  clampFileAttachmentUploadBytes,
  directFileAttachmentUploadBytes,
} from "@noli/client-runtime/state/attachments";
import {
  PROVIDER_SEND_TURN_MAX_DIRECT_FILE_BYTES,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
} from "@noli/contracts/chatAttachment";
import type { ServerConfig } from "@noli/contracts/server";

export type FileAttachmentCapabilities = Pick<
  ServerConfig["environment"]["capabilities"],
  "fileAttachments"
>;

export type UploadRouteConnection = Pick<PreparedConnection, "target" | "httpBaseUrl">;

export type ResolvedFileUploadLimit =
  | { readonly status: "unsupported" }
  | {
      readonly status: "unknown-route";
      /** Guaranteed route-independent limit: `min(advertised, 50 MiB)`. */
      readonly baseMaxBytes: number;
      /** Advertised direct ceiling, bounded at 2 GiB. */
      readonly advertisedMaxBytes: number;
    }
  | { readonly status: "ready"; readonly maxBytes: number; readonly direct: boolean };

/**
 * Resolves the effective upload limit from server capabilities and route. Files up to
 * `min(advertised, 50 MiB)` never wait; `"unknown-route"` applies only when `connection == null`
 * and `advertised.maxUploadBytes > 50 MiB`.
 */
export function resolveFileAttachmentUploadLimit(
  capabilities: FileAttachmentCapabilities | null | undefined,
  connection: UploadRouteConnection | null | undefined,
): ResolvedFileUploadLimit {
  const advertised = capabilities?.fileAttachments;
  if (advertised === undefined) {
    return { status: "unsupported" };
  }
  const baseMaxBytes = clampFileAttachmentUploadBytes(advertised.maxUploadBytes);
  if (connection == null) {
    if (advertised.maxUploadBytes <= PROVIDER_SEND_TURN_MAX_FILE_BYTES) {
      return { status: "ready", maxBytes: baseMaxBytes, direct: false };
    }
    return {
      status: "unknown-route",
      baseMaxBytes,
      advertisedMaxBytes: Math.min(
        advertised.maxUploadBytes,
        PROVIDER_SEND_TURN_MAX_DIRECT_FILE_BYTES,
      ),
    };
  }
  const direct = isDirectUploadConnection(connection, advertised.tailscalePeer);
  return {
    status: "ready",
    maxBytes: directFileAttachmentUploadBytes(advertised.maxUploadBytes, direct),
    direct,
  };
}

/**
 * Interactive picker ceiling for file and video attachments: uses the direct limit when connected
 * directly, and otherwise falls back to `min(advertised, 50 MiB)`.
 */
export function pickerFileAttachmentUploadBytes(
  capabilities: FileAttachmentCapabilities | null | undefined,
  connection: UploadRouteConnection | null | undefined,
): number | undefined {
  const resolved = resolveFileAttachmentUploadLimit(capabilities, connection);
  switch (resolved.status) {
    case "unsupported":
      return undefined;
    case "unknown-route":
      return resolved.baseMaxBytes;
    case "ready":
      return resolved.maxBytes;
  }
}

export function isLargeFileAttachment(attachment: { readonly sizeBytes: number }): boolean {
  return attachment.sizeBytes > PROVIDER_SEND_TURN_MAX_FILE_BYTES;
}

/**
 * Clamps an explicit caller-supplied upload limit to the direct upload ceiling (2 GiB),
 * defaulting to 50 MiB when omitted.
 */
export function clampDirectFileAttachmentUploadBytes(maxBytes: number | undefined): number {
  return directFileAttachmentUploadBytes(maxBytes ?? PROVIDER_SEND_TURN_MAX_FILE_BYTES, true);
}
