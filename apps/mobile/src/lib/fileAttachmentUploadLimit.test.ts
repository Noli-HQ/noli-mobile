import { BearerConnectionTarget } from "@noli/client-runtime/connection";
import { EnvironmentId } from "@noli/contracts/baseSchemas";
import {
  PROVIDER_SEND_TURN_MAX_DIRECT_FILE_BYTES,
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
} from "@noli/contracts/chatAttachment";
import { describe, expect, it } from "vite-plus/test";

import {
  isLargeFileAttachment,
  pickerFileAttachmentUploadBytes,
  resolveFileAttachmentUploadLimit,
  type UploadRouteConnection,
} from "./fileAttachmentUploadLimit";

const MIB = 1024 * 1024;
const TWO_GIB = PROVIDER_SEND_TURN_MAX_DIRECT_FILE_BYTES; // 2^31
const ENV_ID = EnvironmentId.make("environment-1");

const directMeshConnection: UploadRouteConnection = {
  target: new BearerConnectionTarget({
    environmentId: ENV_ID,
    connectionId: "mesh-1",
    label: "Studio",
  }),
  httpBaseUrl: "http://127.0.0.1:4321",
};

const directTailscaleMagicDnsConnection: UploadRouteConnection = {
  target: new BearerConnectionTarget({
    environmentId: ENV_ID,
    connectionId: "ts-1",
    label: "Studio",
  }),
  httpBaseUrl: "https://studio:3773",
};

const nonDirectHttpsConnection: UploadRouteConnection = {
  target: new BearerConnectionTarget({
    environmentId: ENV_ID,
    connectionId: "remote-1",
    label: "Cloud",
  }),
  httpBaseUrl: "https://noli.example.com",
};

describe("resolveFileAttachmentUploadLimit", () => {
  it("returns unsupported when fileAttachments capability is absent", () => {
    expect(resolveFileAttachmentUploadLimit({}, directMeshConnection)).toEqual({
      status: "unsupported",
    });
    expect(pickerFileAttachmentUploadBytes({}, directMeshConnection)).toBeUndefined();
  });

  it("enables 2 GiB on direct Mesh loopback and MagicDNS tailscalePeer connections", () => {
    const directCaps = { fileAttachments: { maxUploadBytes: TWO_GIB } };
    expect(resolveFileAttachmentUploadLimit(directCaps, directMeshConnection)).toEqual({
      status: "ready",
      maxBytes: TWO_GIB,
      direct: true,
    });
    expect(pickerFileAttachmentUploadBytes(directCaps, directMeshConnection)).toBe(TWO_GIB);

    const magicDnsCaps = {
      fileAttachments: { maxUploadBytes: TWO_GIB, tailscalePeer: true as const },
    };
    expect(
      resolveFileAttachmentUploadLimit(magicDnsCaps, directTailscaleMagicDnsConnection),
    ).toEqual({
      status: "ready",
      maxBytes: TWO_GIB,
      direct: true,
    });

    // Clamps anything advertised above 2^31 down to exact 2^31.
    expect(
      resolveFileAttachmentUploadLimit(
        { fileAttachments: { maxUploadBytes: TWO_GIB + 1 } },
        directMeshConnection,
      ),
    ).toEqual({
      status: "ready",
      maxBytes: TWO_GIB,
      direct: true,
    });
  });

  it("clamps to 50 MiB on non-direct HTTPS routes and legacy 50 MiB servers", () => {
    const directCaps = { fileAttachments: { maxUploadBytes: TWO_GIB } };
    expect(resolveFileAttachmentUploadLimit(directCaps, nonDirectHttpsConnection)).toEqual({
      status: "ready",
      maxBytes: PROVIDER_SEND_TURN_MAX_FILE_BYTES,
      direct: false,
    });

    const legacyCaps = { fileAttachments: { maxUploadBytes: PROVIDER_SEND_TURN_MAX_FILE_BYTES } };
    expect(resolveFileAttachmentUploadLimit(legacyCaps, directMeshConnection)).toEqual({
      status: "ready",
      maxBytes: PROVIDER_SEND_TURN_MAX_FILE_BYTES,
      direct: true,
    });
  });

  it("always preserves lower advertised limits (e.g. 1 MiB) on known and unknown routes", () => {
    const oneMibCaps = { fileAttachments: { maxUploadBytes: 1 * MIB } };
    expect(resolveFileAttachmentUploadLimit(oneMibCaps, null)).toEqual({
      status: "ready",
      maxBytes: 1 * MIB,
      direct: false,
    });
    expect(resolveFileAttachmentUploadLimit(oneMibCaps, directMeshConnection)).toEqual({
      status: "ready",
      maxBytes: 1 * MIB,
      direct: true,
    });
    expect(resolveFileAttachmentUploadLimit(oneMibCaps, nonDirectHttpsConnection)).toEqual({
      status: "ready",
      maxBytes: 1 * MIB,
      direct: false,
    });
    expect(pickerFileAttachmentUploadBytes(oneMibCaps, null)).toBe(1 * MIB);
  });

  it("returns unknown-route only when connection is null and advertised limit exceeds 50 MiB", () => {
    const directCaps = { fileAttachments: { maxUploadBytes: TWO_GIB } };
    expect(resolveFileAttachmentUploadLimit(directCaps, null)).toEqual({
      status: "unknown-route",
      baseMaxBytes: PROVIDER_SEND_TURN_MAX_FILE_BYTES,
      advertisedMaxBytes: TWO_GIB,
    });
    expect(pickerFileAttachmentUploadBytes(directCaps, null)).toBe(
      PROVIDER_SEND_TURN_MAX_FILE_BYTES,
    );
  });

  it("identifies large attachments strictly above 50 MiB", () => {
    expect(isLargeFileAttachment({ sizeBytes: PROVIDER_SEND_TURN_MAX_FILE_BYTES })).toBe(false);
    expect(isLargeFileAttachment({ sizeBytes: PROVIDER_SEND_TURN_MAX_FILE_BYTES + 1 })).toBe(true);
    expect(isLargeFileAttachment({ sizeBytes: TWO_GIB })).toBe(true);
  });
});
