import { BearerConnectionTarget } from "@noli/client-runtime/connection";
import { EnvironmentId } from "@noli/contracts/baseSchemas";
import {
  PROVIDER_SEND_TURN_MAX_DIRECT_FILE_BYTES,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
} from "@noli/contracts/chatAttachment";
import { describe, expect, it } from "@effect/vitest";
import { vi } from "vite-plus/test";
vi.mock("../state/atom-registry", () => ({ appAtomRegistry: {} }));

import {
  canUploadComposerAttachment,
  composerAttachmentUploadBlockReason,
  composerAttachmentsStillUploading,
  composerAttachmentUploadKey,
  composerDraftEnvironmentId,
  type ComposerAttachmentUploadRequest,
} from "./composerAttachmentUploadQueue";
import type { UploadRouteConnection } from "./fileAttachmentUploadLimit";

const environmentId = EnvironmentId.make("environment-1");
const directConnection: UploadRouteConnection = {
  target: new BearerConnectionTarget({
    environmentId,
    connectionId: "mesh-1",
    label: "Studio",
  }),
  httpBaseUrl: "http://127.0.0.1:4321",
};
const nonDirectConnection: UploadRouteConnection = {
  target: new BearerConnectionTarget({
    environmentId,
    connectionId: "remote-1",
    label: "Remote",
  }),
  httpBaseUrl: "https://remote.example.com",
};

function request(
  id: string,
  environment = environmentId,
  sizeBytes = 42,
): ComposerAttachmentUploadRequest {
  return {
    environmentId: environment,
    attachment: {
      id,
      type: "file",
      name: `${id}.pdf`,
      mimeType: "application/pdf",
      sizeBytes,
      fileUri: `file:///documents/${id}.pdf`,
    },
  };
}

describe("draft upload scope and offline submission", () => {
  it("resolves thread, new-task, and queued-task drafts without crossing environments", () => {
    expect(composerDraftEnvironmentId("environment-1:thread", [environmentId], [])).toBe(
      environmentId,
    );
    expect(composerDraftEnvironmentId("new-task:environment-1:project", [], [])).toBe(
      environmentId,
    );
    expect(
      composerDraftEnvironmentId(
        "pending-task:message",
        [],
        [{ messageId: "message", environmentId }],
      ),
    ).toBe(environmentId);
    expect(composerDraftEnvironmentId("pending-task:missing", [], [])).toBeNull();
    const colonEnvironment = EnvironmentId.make("a:vcs-status:b");
    expect(
      composerDraftEnvironmentId(
        `${colonEnvironment}:thread`,
        [EnvironmentId.make("a"), colonEnvironment],
        [],
      ),
    ).toBe(colonEnvironment);
    expect(composerDraftEnvironmentId(`new-task:${colonEnvironment}:project`, [], [])).toBe(
      colonEnvironment,
    );
  });

  it("reads an id-keyed new-task draft's environment from its project stamp", () => {
    const stamped = {
      project: {
        environmentId,
        projectId: "project" as never,
        createdAt: "2026-09-05T00:00:00.000Z",
      },
    };
    expect(composerDraftEnvironmentId("new-task:abc123-def456", [], [], stamped)).toBe(
      environmentId,
    );
    expect(composerDraftEnvironmentId("new-task:abc123-def456", [], [])).toBeNull();
    expect(composerDraftEnvironmentId("new-task:environment-2:project", [], [], stamped)).toBe(
      environmentId,
    );
  });

  it("only a failed upload blocks sending; an in-flight one queues instead", () => {
    const key = composerAttachmentUploadKey(environmentId, "file");
    const input = {
      environmentId,
      attachments: [request("file").attachment],
      connected: true,
      serverConfig: {
        environment: {
          capabilities: { fileAttachments: { maxUploadBytes: 1024 } },
        },
      },
      connection: nonDirectConnection,
      states: {},
    };
    expect(composerAttachmentUploadBlockReason(input)).toBeNull();
    expect(composerAttachmentsStillUploading(input)).toBe(true);
    expect(
      composerAttachmentsStillUploading({
        ...input,
        states: { [key]: { status: "uploading", progress: 0.6 } },
      }),
    ).toBe(true);
    expect(composerAttachmentUploadBlockReason({ ...input, connected: false })).toBeNull();
    expect(
      composerAttachmentUploadBlockReason({
        ...input,
        states: { [key]: { status: "failed", reason: "Offline" } },
      }),
    ).toBe("Retry or remove the failed attachment");
    expect(
      composerAttachmentsStillUploading({
        ...input,
        states: { [key]: { status: "failed", reason: "Offline" } },
      }),
    ).toBe(false);
    expect(
      composerAttachmentUploadBlockReason({ ...input, states: { [key]: { status: "ready" } } }),
    ).toBeNull();
    expect(
      composerAttachmentsStillUploading({ ...input, states: { [key]: { status: "ready" } } }),
    ).toBe(false);
    expect(composerAttachmentsStillUploading({ ...input, serverConfig: null })).toBe(false);
    // Loading config while connected must not flash an unsupported error.
    expect(composerAttachmentUploadBlockReason({ ...input, serverConfig: null })).toBeNull();
  });

  it("enforces 2 GiB direct limits, waits on unknown routes above 50 MiB, and preserves 1 MiB server limits", () => {
    const twoGiBConfig = {
      environment: {
        capabilities: {
          fileAttachments: { maxUploadBytes: PROVIDER_SEND_TURN_MAX_DIRECT_FILE_BYTES },
        },
      },
    };
    const oneMiBConfig = {
      environment: {
        capabilities: { fileAttachments: { maxUploadBytes: 1024 * 1024 } },
      },
    };
    const twoMiB = request("two-mib", environmentId, 2 * 1024 * 1024).attachment;
    const largeZip = request("large-zip", environmentId, 200 * 1024 * 1024).attachment;
    const exactTwoGiB = request(
      "exact-2g",
      environmentId,
      PROVIDER_SEND_TURN_MAX_DIRECT_FILE_BYTES,
    ).attachment;
    const overTwoGiB = request(
      "over-2g",
      environmentId,
      PROVIDER_SEND_TURN_MAX_DIRECT_FILE_BYTES + 1,
    ).attachment;

    // 2 MiB file against a 1 MiB server is rejected on known and unknown routes alike.
    for (const connection of [directConnection, nonDirectConnection, null]) {
      expect(canUploadComposerAttachment(twoMiB, oneMiBConfig, connection)).toBe(false);
      expect(
        composerAttachmentsStillUploading({
          environmentId,
          attachments: [twoMiB],
          serverConfig: oneMiBConfig,
          connection,
          states: {},
        }),
      ).toBe(false);
      expect(
        composerAttachmentUploadBlockReason({
          environmentId,
          attachments: [twoMiB],
          connected: true,
          serverConfig: oneMiBConfig,
          connection,
          states: {},
        }),
      ).toContain("exceeds the 1 MB attachment limit.");
    }

    // 2 GiB direct route allows exact 2^31 and rejects 2^31 + 1.
    expect(canUploadComposerAttachment(exactTwoGiB, twoGiBConfig, directConnection)).toBe(true);
    expect(canUploadComposerAttachment(overTwoGiB, twoGiBConfig, directConnection)).toBe(false);

    // Unknown route (connection === null) allows <= 50 MiB, waits for (50 MiB, 2 GiB], rejects > 2 GiB.
    const smallFile = request("small", environmentId, PROVIDER_SEND_TURN_MAX_FILE_BYTES).attachment;
    expect(canUploadComposerAttachment(smallFile, twoGiBConfig, null)).toBe(true);
    expect(canUploadComposerAttachment(largeZip, twoGiBConfig, null)).toBe(false);
    expect(
      composerAttachmentsStillUploading({
        environmentId,
        attachments: [largeZip],
        serverConfig: twoGiBConfig,
        connection: null,
        states: {},
      }),
    ).toBe(true);
    expect(
      composerAttachmentUploadBlockReason({
        environmentId,
        attachments: [largeZip],
        connected: true,
        serverConfig: twoGiBConfig,
        connection: null,
        states: {},
      }),
    ).toBeNull();
    expect(
      composerAttachmentUploadBlockReason({
        environmentId,
        attachments: [overTwoGiB],
        connected: true,
        serverConfig: twoGiBConfig,
        connection: null,
        states: {},
      }),
    ).toContain("exceeds the 2048 MB attachment limit.");

    // Route downgrade from direct 2 GiB to non-direct 50 MiB surfaces the 50 MiB block reason.
    expect(
      composerAttachmentUploadBlockReason({
        environmentId,
        attachments: [largeZip],
        connected: true,
        serverConfig: twoGiBConfig,
        connection: nonDirectConnection,
        states: {},
      }),
    ).toContain("exceeds the 50 MB attachment limit.");

    // Already uploaded to the same environment is exempt from route-downgrade rejection.
    const alreadyUploaded = {
      ...largeZip,
      uploadedAttachmentId: "uploaded-1",
      uploadEnvironmentId: environmentId,
    };
    expect(
      composerAttachmentUploadBlockReason({
        environmentId,
        attachments: [alreadyUploaded],
        connected: true,
        serverConfig: twoGiBConfig,
        connection: nonDirectConnection,
        states: {},
      }),
    ).toBeNull();
  });
});
