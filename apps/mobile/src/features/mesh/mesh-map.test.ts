import {
  BearerConnectionTarget,
  type ConnectionCatalogEntry,
  type ConnectionVersionSkew,
  type EnvironmentConnectionPhase,
} from "@noli/client-runtime/connection";
import { EnvironmentId } from "@noli/contracts/baseSchemas";
import type { ServerConfig } from "@noli/contracts/server";
import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import type { MeshPeer, NodeStatus } from "../../../modules/noli-mesh";
import type { ConnectedEnvironmentSummary } from "../../state/remote-runtime-types";
import type { MeshMachineRow } from "./machine-list";
import {
  buildMobileSpatialTopology,
  canOfferPairAgain,
  classifyMachineNode,
  machineTransportCopy,
  resolveMachineDetailTarget,
  resolveMobileOutboundRoute,
} from "./mesh-map";

const A = "a".repeat(64);
const B = "b".repeat(64);
const C = "c".repeat(64);
const D = "d".repeat(64);
const envA = EnvironmentId.make("env-a");
const envB = EnvironmentId.make("env-b");
const envC = EnvironmentId.make("env-c");
const envD = EnvironmentId.make("env-d");

const entry = (
  environmentId: EnvironmentId,
  connectionId: string,
  label: string,
  versionSkew?: ConnectionVersionSkew,
): ConnectionCatalogEntry => ({
  target: new BearerConnectionTarget({ environmentId, label, connectionId }),
  profile: Option.none(),
  enabled: true,
  ...(versionSkew === undefined ? {} : { versionSkew }),
});

const summary = (
  environmentId: EnvironmentId,
  connectionState: EnvironmentConnectionPhase,
  overrides: Partial<ConnectedEnvironmentSummary> = {},
): ConnectedEnvironmentSummary => ({
  environmentId,
  environmentLabel: "Studio",
  displayUrl: "https://mesh.invalid",
  isEnabled: true,
  isPinned: false,
  connectionState,
  connectionError: null,
  connectionErrorTraceId: null,
  ...overrides,
});

const status = (overrides: Partial<NodeStatus> = {}): NodeStatus => ({
  enabled: true,
  state: "online",
  auth_url: null,
  error: null,
  instance_id: "f".repeat(64),
  name: "iPhone",
  peers: [],
  servers: [],
  controllers: [],
  pairings: [],
  tailscale: {
    enabled: true,
    state: "online",
    control_url: "",
    auth_url: null,
    error: null,
  },
  lan: {
    enabled: true,
    state: "online",
    error: null,
  },
  ...overrides,
});

const peer = (overrides: Partial<MeshPeer>): MeshPeer => ({
  peer_id: "p-1",
  instance_id: A,
  name: "studio",
  online: true,
  paired: true,
  ...overrides,
});

const registeredRow = (overrides: Partial<MeshMachineRow> = {}): MeshMachineRow => ({
  instanceId: A,
  name: "studio",
  presence: "online",
  paired: true,
  state: { kind: "registered", environmentId: envA, enabled: true },
  ...overrides,
});

describe("resolveMobileOutboundRoute", () => {
  it("unions transports across duplicate online peers and counts only live local stages", () => {
    const dual = status({
      peers: [
        peer({ peer_id: "", transports: ["lan"] }),
        peer({ peer_id: "ts-1", transports: ["tailscale"] }),
      ],
    });
    expect(resolveMobileOutboundRoute(dual, A)).toBe("lan_and_remote");

    // Local LAN stage off: drops lan even if peer entry still lists it.
    const lanOff = status({
      lan: { enabled: false, state: "disabled", error: null },
      peers: [peer({ transports: ["lan", "tailscale"] })],
    });
    expect(resolveMobileOutboundRoute(lanOff, A)).toBe("remote_only");

    // Remote stage off: drops tailscale.
    const remoteOff = status({
      tailscale: {
        enabled: false,
        state: "disabled",
        control_url: "",
        auth_url: null,
        error: null,
      },
      peers: [peer({ transports: ["lan", "tailscale"] })],
    });
    expect(resolveMobileOutboundRoute(remoteOff, A)).toBe("lan_only");

    // Mesh globally disabled or status missing: unknown.
    expect(resolveMobileOutboundRoute(status({ enabled: false }), A)).toBe("unknown");
    expect(resolveMobileOutboundRoute(null, A)).toBe("unknown");
  });
});

describe("machineTransportCopy", () => {
  it("formats truthful controller-only outbound availability with no middle-dot glue", () => {
    expect(machineTransportCopy("lan_and_remote", "Tailscale")).toBe(
      "Local network preferred, Tailscale available",
    );
    expect(machineTransportCopy("lan_and_remote", "hs.example.com")).toBe(
      "Local network preferred, hs.example.com available",
    );
    expect(machineTransportCopy("lan_only", "Tailscale")).toBe("Available on Local network");
    expect(machineTransportCopy("remote_only", "hs.example.com")).toBe(
      "Available on hs.example.com",
    );
    expect(machineTransportCopy("unknown", "Tailscale")).toBeNull();
    expect(machineTransportCopy(null, "Tailscale")).toBeNull();
  });
});

describe("classifyMachineNode (exhaustive single-pass classifier)", () => {
  const ownA = entry(envA, `mesh:${A}`, "studio");

  it("classifies all non-registered states into attention with truthful details", () => {
    expect(
      classifyMachineNode({
        row: {
          instanceId: A,
          name: "studio",
          presence: "online",
          paired: true,
          state: { kind: "denied" },
        },
        status: status(),
        own: undefined,
        summary: undefined,
        skew: undefined,
        refused: false,
        remoteLabel: "Tailscale",
      }),
    ).toMatchObject({
      mapZone: "attention",
      connectionLabel: "Pairing needed",
      detail: "This machine no longer accepts this device.",
    });

    expect(
      classifyMachineNode({
        row: {
          instanceId: A,
          name: "studio",
          presence: "online",
          paired: true,
          state: { kind: "older" },
        },
        status: status(),
        own: undefined,
        summary: undefined,
        skew: undefined,
        refused: false,
        remoteLabel: "Tailscale",
      }),
    ).toMatchObject({
      mapZone: "attention",
      connectionLabel: "Needs update",
      detail: "This machine runs an older Noli. Update Noli on it to use it here.",
    });

    expect(
      classifyMachineNode({
        row: {
          instanceId: A,
          name: "studio",
          presence: "online",
          paired: true,
          state: { kind: "settingUp" },
        },
        status: status(),
        own: undefined,
        summary: undefined,
        skew: undefined,
        refused: false,
        remoteLabel: "Tailscale",
      }),
    ).toMatchObject({
      mapZone: "attention",
      connectionLabel: "Setting up",
    });

    const holder = { instanceId: B, environmentId: envB, label: "Old Studio" };
    expect(
      classifyMachineNode({
        row: {
          instanceId: A,
          name: "studio",
          presence: "unknown",
          paired: true,
          state: { kind: "waiting", holder, holderOnline: true },
        },
        status: status(),
        own: undefined,
        summary: undefined,
        skew: undefined,
        refused: false,
        remoteLabel: "Tailscale",
      }).detail,
    ).toMatch(/Old Studio is online, so it is another machine/);
  });

  it("handles all 7 EnvironmentConnectionPhase values including reconnecting, available, and offline × presence", () => {
    // connected -> lan / remote / live_unknown
    const lanOnline = classifyMachineNode({
      row: registeredRow(),
      status: status({ peers: [peer({ transports: ["lan", "tailscale"] })] }),
      own: ownA,
      summary: summary(envA, "connected"),
      skew: undefined,
      refused: false,
      remoteLabel: "Tailscale",
    });
    expect(lanOnline).toMatchObject({
      mapZone: "lan",
      dualPath: true,
      connectionLabel: "Online",
      transportCopy: "Local network preferred, Tailscale available",
    });

    // status === null && connected -> live_unknown (never misattributed)
    expect(
      classifyMachineNode({
        row: registeredRow({ paired: null, presence: "unknown" }),
        status: null,
        own: ownA,
        summary: summary(envA, "connected"),
        skew: undefined,
        refused: false,
        remoteLabel: "Tailscale",
      }),
    ).toMatchObject({
      mapZone: "live_unknown",
      dualPath: false,
      connectionLabel: "Online",
      transportCopy: null,
    });

    // reconnecting (with error) -> attention, error beats presence === "online"
    const reconnecting = classifyMachineNode({
      row: registeredRow({ presence: "online" }),
      status: status(),
      own: ownA,
      summary: summary(envA, "reconnecting", { connectionError: "handshake timed out" }),
      skew: undefined,
      refused: false,
      remoteLabel: "Tailscale",
    });
    expect(reconnecting.mapZone).toBe("attention");
    expect(reconnecting.connectionLabel).toContain("handshake timed out");

    // error -> attention, beats presence === "online"
    const failed = classifyMachineNode({
      row: registeredRow({ presence: "online" }),
      status: status(),
      own: ownA,
      summary: summary(envA, "error", { connectionError: "TLS refused" }),
      skew: undefined,
      refused: false,
      remoteLabel: "Tailscale",
    });
    expect(failed.mapZone).toBe("attention");
    expect(failed.connectionLabel).toContain("TLS refused");

    // connecting -> attention
    expect(
      classifyMachineNode({
        row: registeredRow(),
        status: status(),
        own: ownA,
        summary: summary(envA, "connecting"),
        skew: undefined,
        refused: false,
        remoteLabel: "Tailscale",
      }),
    ).toMatchObject({ mapZone: "attention", connectionLabel: "Connecting…" });

    // available × presence
    expect(
      classifyMachineNode({
        row: registeredRow({ presence: "online" }),
        status: status(),
        own: ownA,
        summary: summary(envA, "available"),
        skew: undefined,
        refused: false,
        remoteLabel: "Tailscale",
      }),
    ).toMatchObject({ mapZone: "offline", connectionLabel: "Available" });

    // offline × {online, offline, unknown} with Mesh on & off
    expect(
      classifyMachineNode({
        row: registeredRow({ presence: "online" }),
        status: status(),
        own: ownA,
        summary: summary(envA, "offline"),
        skew: undefined,
        refused: false,
        remoteLabel: "Tailscale",
      }),
    ).toMatchObject({ mapZone: "attention", connectionLabel: "Connecting…" });

    expect(
      classifyMachineNode({
        row: registeredRow({ presence: "offline" }),
        status: status(),
        own: ownA,
        summary: summary(envA, "offline"),
        skew: undefined,
        refused: false,
        remoteLabel: "Tailscale",
      }),
    ).toMatchObject({ mapZone: "offline", connectionLabel: "Offline" });

    expect(
      classifyMachineNode({
        row: registeredRow({ presence: "unknown" }),
        status: status(),
        own: ownA,
        summary: summary(envA, "offline"),
        skew: undefined,
        refused: false,
        remoteLabel: "Tailscale",
      }),
    ).toMatchObject({ mapZone: "offline", connectionLabel: "Not discovered" });

    expect(
      classifyMachineNode({
        row: registeredRow({ presence: "online" }),
        status: status({ enabled: false }),
        own: ownA,
        summary: summary(envA, "offline"),
        skew: undefined,
        refused: false,
        remoteLabel: "Tailscale",
      }),
    ).toMatchObject({ mapZone: "offline", connectionLabel: "Off" });
  });

  it("distinguishes client skew, server skew, and skew-less unsupported accurately", () => {
    const clientSkew: ConnectionVersionSkew = {
      behind: "client",
      serverLabel: "studio",
      serverVersion: "0.9.0",
    };
    const serverSkew: ConnectionVersionSkew = {
      behind: "server",
      serverLabel: "studio",
      serverVersion: "0.1.0",
    };

    const clientResult = classifyMachineNode({
      row: registeredRow(),
      status: status(),
      own: entry(envA, `mesh:${A}`, "studio", clientSkew),
      summary: summary(envA, "unsupported"),
      skew: clientSkew,
      refused: false,
      remoteLabel: "Tailscale",
    });
    expect(clientResult.mapZone).toBe("attention");
    expect(clientResult.connectionLabel).toBe("App update needed");
    expect(clientResult.detail).toContain("This app is older than studio");

    const serverResult = classifyMachineNode({
      row: registeredRow(),
      status: status(),
      own: entry(envA, `mesh:${A}`, "studio", serverSkew),
      summary: summary(envA, "unsupported"),
      skew: serverSkew,
      refused: false,
      remoteLabel: "Tailscale",
    });
    expect(serverResult.mapZone).toBe("attention");
    expect(serverResult.connectionLabel).toBe("Needs update");
    expect(serverResult.detail).toContain("studio runs an older Noli");

    const noSkewResult = classifyMachineNode({
      row: registeredRow(),
      status: status(),
      own: ownA,
      summary: summary(envA, "unsupported", { connectionError: "Policy rejected client" }),
      skew: undefined,
      refused: false,
      remoteLabel: "Tailscale",
    });
    expect(noSkewResult.mapZone).toBe("attention");
    expect(noSkewResult.connectionLabel).toBe("Not supported");
    expect(noSkewResult.detail).toBe("Policy rejected client");
  });

  it("handles edge combinations without overlap or missing buckets", () => {
    const serverSkew: ConnectionVersionSkew = {
      behind: "server",
      serverLabel: "studio",
      serverVersion: "0.1.0",
    };
    // Disabled + skew -> Offline ("Off"), never double-bucketed.
    expect(
      classifyMachineNode({
        row: registeredRow({ state: { kind: "registered", environmentId: envA, enabled: false } }),
        status: status(),
        own: entry(envA, `mesh:${A}`, "studio", serverSkew),
        summary: summary(envA, "unsupported", { isEnabled: false }),
        skew: serverSkew,
        refused: true,
        remoteLabel: "Tailscale",
      }),
    ).toMatchObject({ mapZone: "offline", connectionLabel: "Off" });

    // Mesh globally off + stale connected summary -> Offline ("Off").
    expect(
      classifyMachineNode({
        row: registeredRow(),
        status: status({ enabled: false }),
        own: ownA,
        summary: summary(envA, "connected"),
        skew: undefined,
        refused: false,
        remoteLabel: "Tailscale",
      }),
    ).toMatchObject({ mapZone: "offline", connectionLabel: "Off" });

    // Enabled + owned entry + missing summary -> Needs attention ("Setting up").
    expect(
      classifyMachineNode({
        row: registeredRow(),
        status: status(),
        own: ownA,
        summary: undefined,
        skew: undefined,
        refused: false,
        remoteLabel: "Tailscale",
      }),
    ).toMatchObject({ mapZone: "attention", connectionLabel: "Setting up" });

    // afterReset applies ONLY to paired === false; already re-paired rows stay active/normal.
    const rePairedAfterReset = classifyMachineNode({
      row: registeredRow({ paired: true, afterReset: true }),
      status: status({ peers: [peer({ transports: ["lan"] })] }),
      own: ownA,
      summary: summary(envA, "connected"),
      skew: undefined,
      refused: false,
      remoteLabel: "Tailscale",
    });
    expect(rePairedAfterReset.mapZone).toBe("lan");
    expect(rePairedAfterReset.connectionLabel).toBe("Online");

    const unpairedAfterReset = classifyMachineNode({
      row: registeredRow({ paired: false, afterReset: true }),
      status: status(),
      own: ownA,
      summary: summary(envA, "connected"),
      skew: undefined,
      refused: false,
      remoteLabel: "Tailscale",
    });
    expect(unpairedAfterReset.mapZone).toBe("attention");
    expect(unpairedAfterReset.connectionLabel).toBe("Pairing needed");
    expect(unpairedAfterReset.detail).toMatch(/Pair it again to keep/);
  });
});

describe("buildMobileSpatialTopology", () => {
  it("enforces ownEntry ownership and zero duplication across all buckets", () => {
    const rows: MeshMachineRow[] = [
      registeredRow({
        instanceId: A,
        name: "studio",
        state: { kind: "registered", environmentId: envA, enabled: true },
      }),
      registeredRow({
        instanceId: B,
        name: "cloud",
        state: { kind: "registered", environmentId: envB, enabled: true },
      }),
      // Mid-handover: row C points at envA, which is still owned by A in catalog -> must NOT inherit A's connected summary!
      registeredRow({
        instanceId: C,
        name: "reinstalled",
        state: { kind: "registered", environmentId: envA, enabled: true },
      }),
      registeredRow({
        instanceId: D,
        name: "work",
        presence: "offline",
        state: { kind: "registered", environmentId: envD, enabled: false },
      }),
    ];

    const topology = buildMobileSpatialTopology({
      status: status({
        peers: [
          peer({ instance_id: A, transports: ["lan", "tailscale"] }),
          peer({ instance_id: B, transports: ["tailscale"] }),
        ],
      }),
      rows,
      entries: new Map([
        [envA, entry(envA, `mesh:${A}`, "studio")],
        [envB, entry(envB, `mesh:${B}`, "cloud")],
        [envD, entry(envD, `mesh:${D}`, "work")],
      ]),
      summaries: new Map([
        [envA, summary(envA, "connected")],
        [envB, summary(envB, "connected")],
        [envC, summary(envC, "connected")],
        [envD, summary(envD, "offline", { isEnabled: false })],
      ]),
      serverConfigs: new Map<EnvironmentId, ServerConfig>(),
      refused: new Set(),
    });

    expect(topology.lanPeers.map((n) => n.row.instanceId)).toEqual([A]);
    expect(topology.lanPeers[0]?.dualPath).toBe(true);
    expect(topology.remotePeers.map((n) => n.row.instanceId)).toEqual([B]);
    // C does not own envA -> Setting up in attentionPeers, hasOwnRegistration === false
    expect(topology.attentionPeers.map((n) => n.row.instanceId)).toEqual([C]);
    expect(topology.attentionPeers[0]?.hasOwnRegistration).toBe(false);
    expect(topology.attentionPeers[0]?.summary).toBeUndefined();
    expect(topology.offlinePeers.map((n) => n.row.instanceId)).toEqual([D]);

    // Zero-duplication invariant: union of bucket ids equals all rows with no repeats.
    const bucketed = [
      ...topology.lanPeers,
      ...topology.remotePeers,
      ...topology.liveUnknownPeers,
      ...topology.attentionPeers,
      ...topology.offlinePeers,
    ].map((n) => n.row.instanceId);
    expect(new Set(bucketed).size).toBe(bucketed.length);
    expect(bucketed).toHaveLength(rows.length);
  });

  it("enforces strict ownership, mid-Forget deleting guard, and Pair again gate for Machine detail", () => {
    const topology = buildMobileSpatialTopology({
      status: status({ peers: [peer({ instance_id: A, transports: ["lan"] })] }),
      rows: [
        registeredRow({ instanceId: A, name: "studio" }),
        registeredRow({
          instanceId: C,
          name: "unowned",
          state: { kind: "registered", environmentId: envA, enabled: true },
        }),
        registeredRow({
          instanceId: B,
          name: "after-reset-paired",
          afterReset: true,
          paired: true,
        }),
        registeredRow({
          instanceId: D,
          name: "after-reset-unpaired",
          afterReset: true,
          paired: false,
        }),
      ],
      entries: new Map([[envA, entry(envA, `mesh:${A}`, "studio")]]),
      summaries: new Map([[envA, summary(envA, "connected")]]),
      serverConfigs: new Map<EnvironmentId, ServerConfig>(),
      refused: new Set(),
    });

    // Instance-keyed detail for C (which does NOT own envA) NEVER resolves envA
    const unowned = resolveMachineDetailTarget({
      instanceId: C,
      topology,
      retired: [],
      connectedEnvironments: [summary(envA, "connected")],
    });
    expect(unowned.node?.row.instanceId).toBe(C);
    expect(unowned.resolvedEnvironmentId).toBeNull();
    expect(unowned.legacyEnvironment).toBeUndefined();

    // Instance-keyed detail for a missing instance NEVER falls back to legacy environment
    const missingInstance = resolveMachineDetailTarget({
      instanceId: "missing",
      environmentId: envA,
      topology,
      retired: [],
      connectedEnvironments: [summary(envA, "connected")],
    });
    expect(missingInstance.node).toBeUndefined();
    expect(missingInstance.legacyEnvironment).toBeUndefined();
    expect(missingInstance.resolvedEnvironmentId).toBeNull();

    // Mid-Forget guard takes precedence over legacy environment fallback
    const midForget = resolveMachineDetailTarget({
      environmentId: envB,
      topology,
      retired: [{ instanceId: B, environmentId: envB, machineName: "cloud", deleting: true }],
      connectedEnvironments: [summary(envB, "connected")],
    });
    expect(midForget.deletingRetired?.environmentId).toBe(envB);
    expect(midForget.legacyEnvironment).toBeUndefined();
    expect(midForget.resolvedEnvironmentId).toBeNull();

    // Legacy environment-keyed fallback works when not deleting and no owned node exists
    const legacy = resolveMachineDetailTarget({
      environmentId: envB,
      topology,
      retired: [],
      connectedEnvironments: [summary(envB, "connected")],
    });
    expect(legacy.legacyEnvironment?.environmentId).toBe(envB);
    expect(legacy.resolvedEnvironmentId).toBe(envB);

    // Pair again gate: afterReset applies ONLY when paired === false
    const pairedAfterReset = topology.all.find((n) => n.row.instanceId === B)!;
    const unpairedAfterReset = topology.all.find((n) => n.row.instanceId === D)!;
    expect(canOfferPairAgain(pairedAfterReset)).toBe(false);
    expect(canOfferPairAgain(unpairedAfterReset)).toBe(true);
  });
});
