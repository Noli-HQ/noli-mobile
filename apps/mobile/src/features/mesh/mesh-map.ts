import {
  versionSkewSummary,
  type ConnectionCatalogEntry,
  type ConnectionVersionSkew,
  type EnvironmentConnectionPresentation,
} from "@noli/client-runtime/connection";
import type { EnvironmentId } from "@noli/contracts/baseSchemas";
import { resolveMachineBadge, resolveMachineIcon, type ServerConfig } from "@noli/contracts/server";
import type { KnownMachineIconId } from "@noli/contracts/machineIcons";
import { msg } from "gt-react-native";

import type { NodeStatus, PeerTransport } from "../../../modules/noli-mesh";
import { m, type MessageResolver } from "../../i18n/messages";
import type { ConnectedEnvironmentSummary } from "../../state/remote-runtime-types";
import { environmentStatusText } from "../connection/environmentStatusText";
import { ownEntry, type MeshMachineRow, type RetiredRow } from "./machine-list";
import { controlServerLabel } from "./stage";

export type MobileOutboundRoute = "lan_only" | "remote_only" | "lan_and_remote" | "unknown";

export type MobileMapZone = "lan" | "remote" | "live_unknown" | "attention" | "offline";

export interface MobileMachineNode {
  readonly row: MeshMachineRow;
  readonly summary: ConnectedEnvironmentSummary | undefined;
  readonly skew: ConnectionVersionSkew | undefined;
  readonly hasOwnRegistration: boolean;
  readonly refused: boolean;
  readonly look: { readonly icon: KnownMachineIconId; readonly badge: KnownMachineIconId | null };
  readonly outbound: MobileOutboundRoute | null;
  readonly mapZone: MobileMapZone;
  readonly dualPath: boolean;
  readonly connectionLabel: string;
  readonly detail: string | null;
  readonly transportCopy: string | null;
}

export interface MobileSpatialTopology {
  readonly lanPeers: readonly MobileMachineNode[];
  readonly remotePeers: readonly MobileMachineNode[];
  readonly liveUnknownPeers: readonly MobileMachineNode[];
  readonly attentionPeers: readonly MobileMachineNode[];
  readonly offlinePeers: readonly MobileMachineNode[];
  readonly all: readonly MobileMachineNode[];
}

/**
 * Resolves the verified outbound transports available to reach `instanceId` right now.
 * Counts only transports whose own local stage is online and unions transports across
 * all matching online peer records for the same `instance_id`.
 */
export function resolveMobileOutboundRoute(
  status: NodeStatus | null,
  instanceId: string,
): MobileOutboundRoute {
  if (status === null || !status.enabled) return "unknown";
  const lanLive = status.lan.enabled && status.lan.state === "online";
  const remoteLive = status.tailscale.enabled && status.tailscale.state === "online";
  if (!lanLive && !remoteLive) return "unknown";

  const union = new Set<PeerTransport>();
  for (const peer of status.peers) {
    if (peer.instance_id !== instanceId || !peer.online || peer.transports === undefined) continue;
    for (const transport of peer.transports) {
      union.add(transport);
    }
  }

  const hasLan = lanLive && union.has("lan");
  const hasRemote = remoteLive && union.has("tailscale");
  if (hasLan && hasRemote) return "lan_and_remote";
  if (hasLan) return "lan_only";
  if (hasRemote) return "remote_only";
  return "unknown";
}

/** Truthful controller-only outbound route availability copy, separated from connection status. */
export function machineTransportCopy(
  outbound: MobileOutboundRoute | null,
  remoteLabel: string,
  resolve: MessageResolver = m,
): string | null {
  switch (outbound) {
    case "lan_and_remote":
      return resolve(msg`Local network preferred, ${{ server: remoteLabel }} available`);
    case "lan_only":
      return resolve(msg("Available on Local network"));
    case "remote_only":
      return resolve(msg`Available on ${{ server: remoteLabel }}`);
    case "unknown":
    case null:
      return null;
  }
}

interface ClassificationResult {
  readonly mapZone: MobileMapZone;
  readonly connectionLabel: string;
  readonly detail: string | null;
  readonly outbound: MobileOutboundRoute | null;
  readonly dualPath: boolean;
  readonly transportCopy: string | null;
}

function claimantDetail(claimant: string | undefined, resolve: MessageResolver): string | null {
  if (claimant === undefined) return null;
  return resolve(
    msg`${{ machine: claimant }} reports the same environment and can use what this device keeps of it, if it is the same machine.`,
  );
}

function buildConnectionPresentation(
  summary: ConnectedEnvironmentSummary,
  skew: ConnectionVersionSkew | undefined,
): EnvironmentConnectionPresentation {
  return {
    phase: summary.connectionState,
    error: summary.connectionError,
    ...(summary.i18nConnectionError === undefined
      ? {}
      : { i18nError: summary.i18nConnectionError }),
    traceId: summary.connectionErrorTraceId,
    ...(skew === undefined ? {} : { versionSkew: skew }),
  };
}

/**
 * Single ordered, mutually-exclusive, exhaustive classifier assigning every Mesh machine
 * to exactly one spatial zone and connection label (zero overlap, zero unclassified gaps).
 */
export function classifyMachineNode(input: {
  readonly row: MeshMachineRow;
  readonly status: NodeStatus | null;
  readonly own: ConnectionCatalogEntry | undefined;
  readonly summary: ConnectedEnvironmentSummary | undefined;
  readonly skew: ConnectionVersionSkew | undefined;
  readonly refused: boolean;
  readonly remoteLabel: string;
  readonly resolve?: MessageResolver;
}): ClassificationResult {
  const resolve = input.resolve ?? m;
  const { row, status, own, summary, skew, refused, remoteLabel } = input;
  const inactive = (
    mapZone: "attention" | "offline",
    connectionLabel: string,
    detail: string | null = null,
  ): ClassificationResult => ({
    mapZone,
    connectionLabel,
    detail,
    outbound: null,
    dualPath: false,
    transportCopy: null,
  });

  // 1. Non-registered states first (ordered switch over MachineState["kind"]).
  const state = row.state;
  switch (state.kind) {
    case "denied":
      return inactive(
        "attention",
        resolve(msg("Pairing needed")),
        resolve(msg("This machine no longer accepts this device.")),
      );
    case "older":
      return inactive(
        "attention",
        resolve(msg("Needs update")),
        resolve(msg("This machine runs an older Noli. Update Noli on it to use it here.")),
      );
    case "waiting": {
      if (state.holder === null) {
        return inactive(
          "attention",
          resolve(msg("Waiting")),
          resolve(msg("Waiting while this device deletes what it kept for this environment.")),
        );
      }
      const base = resolve(
        msg`Waiting: it reports the same environment as ${{ holder: state.holder.label }}, which this device keeps data for.`,
      );
      const detail = state.holderOnline
        ? `${base} ${resolve(
            msg`${{ label: state.holder.label }} is online, so it is another machine. Forget the one that isn't yours.`,
          )}`
        : base;
      return inactive("attention", resolve(msg("Waiting")), detail);
    }
    case "settingUp":
      return inactive(
        "attention",
        resolve(msg("Setting up")),
        resolve(msg("Setting up the connection.")),
      );
    case "registered":
      break;
  }

  // 2. Registered rows — strict top-down precedence.
  // Step A: unpaired outranks switched-off, skew, and connected.
  if (row.paired === false) {
    if (row.afterReset === true) {
      return inactive(
        "attention",
        resolve(msg("Pairing needed")),
        resolve(
          msg(
            "Paired with this device's old identity. Pair it again to keep what this device holds for it.",
          ),
        ),
      );
    }
    const detail =
      row.claimant === undefined
        ? resolve(
            msg(
              "No longer paired with this device. Forget it to delete what this device keeps of it.",
            ),
          )
        : resolve(
            msg`No longer paired with this device. ${{ machine: row.claimant }} can use what this device keeps of it, if it is the same machine.`,
          );
    return inactive("attention", resolve(msg("No longer paired")), detail);
  }

  const claimant = claimantDetail(row.claimant, resolve);

  // Step B: switched off outranks refused, version skew, and connection state.
  if (!state.enabled) {
    return inactive(
      "offline",
      resolve(msg({ context: "a machine switched off on this phone" })`Off`),
      claimant,
    );
  }

  // Step C: enabled & paired, refused this device.
  if (refused) {
    return inactive(
      "attention",
      resolve(msg("Pairing needed")),
      resolve(msg("This machine no longer accepts this device.")),
    );
  }

  // Step D: enabled & paired, awaiting owned catalog registration or summary installation.
  if (own === undefined || summary === undefined) {
    return inactive(
      "attention",
      resolve(msg("Setting up")),
      resolve(msg("Setting up the connection.")),
    );
  }

  // Step E: Exhaustive switch over all 7 EnvironmentConnectionPhase values.
  const connection = buildConnectionPresentation(summary, skew);
  const meshDisabled = status !== null && !status.enabled;

  switch (summary.connectionState) {
    case "unsupported": {
      if (skew?.behind === "client") {
        return inactive(
          "attention",
          resolve(msg("App update needed")),
          versionSkewSummary(skew, resolve),
        );
      }
      if (skew?.behind === "server") {
        return inactive(
          "attention",
          resolve(msg("Needs update")),
          versionSkewSummary(skew, resolve),
        );
      }
      return inactive(
        "attention",
        resolve(msg("Not supported")),
        environmentStatusText(connection, resolve),
      );
    }
    case "error":
      return inactive("attention", environmentStatusText(connection, resolve), claimant);
    case "reconnecting":
      return inactive("attention", environmentStatusText(connection, resolve), claimant);
    case "connecting":
      return inactive("attention", resolve(msg("Connecting…")), claimant);
    case "connected": {
      if (meshDisabled) {
        return inactive(
          "offline",
          resolve(msg({ context: "a machine switched off on this phone" })`Off`),
          claimant,
        );
      }
      if (skew !== undefined) {
        return inactive(
          "attention",
          skew.behind === "client"
            ? resolve(msg("App update needed"))
            : resolve(msg("Needs update")),
          versionSkewSummary(skew, resolve),
        );
      }
      const outbound = resolveMobileOutboundRoute(status, row.instanceId);
      const mapZone: MobileMapZone =
        outbound === "lan_and_remote" || outbound === "lan_only"
          ? "lan"
          : outbound === "remote_only"
            ? "remote"
            : "live_unknown";
      return {
        mapZone,
        connectionLabel: resolve(msg({ context: "a machine seen on the tailnet now" })`Online`),
        detail: claimant,
        outbound,
        dualPath: outbound === "lan_and_remote",
        transportCopy: machineTransportCopy(outbound, remoteLabel, resolve),
      };
    }
    case "available": {
      if (meshDisabled) {
        return inactive(
          "offline",
          resolve(msg({ context: "a machine switched off on this phone" })`Off`),
          claimant,
        );
      }
      const label =
        row.presence === "online"
          ? resolve(msg({ context: "connection status" })`Available`)
          : row.presence === "unknown"
            ? resolve(msg("Not discovered"))
            : resolve(msg({ context: "a machine not on the tailnet now" })`Offline`);
      return inactive("offline", label, claimant);
    }
    case "offline": {
      if (meshDisabled) {
        return inactive(
          "offline",
          resolve(msg({ context: "a machine switched off on this phone" })`Off`),
          claimant,
        );
      }
      // The follower suspends enabled entries while refreshing or backing off a session,
      // and `presentPausedEntry` surfaces them as `offline`; avoid mislabeling a mesh-online
      // machine as Offline during foreground return or reconnect.
      if (row.presence === "online") {
        return inactive("attention", resolve(msg("Connecting…")), claimant);
      }
      const label =
        row.presence === "unknown"
          ? resolve(msg("Not discovered"))
          : resolve(msg({ context: "a machine not on the tailnet now" })`Offline`);
      return inactive("offline", label, claimant);
    }
    default: {
      const exhaustive: never = summary.connectionState;
      return exhaustive;
    }
  }
}

/**
 * Builds the non-overlapping spatial topology for all paired, stored, and pending machines.
 * Enforces the `ownEntry` guard before attaching catalog summaries, skew, or server configs.
 */
export function buildMobileSpatialTopology(input: {
  readonly status: NodeStatus | null;
  readonly rows: readonly MeshMachineRow[];
  readonly entries: ReadonlyMap<EnvironmentId, ConnectionCatalogEntry>;
  readonly summaries: ReadonlyMap<EnvironmentId, ConnectedEnvironmentSummary>;
  readonly serverConfigs: ReadonlyMap<EnvironmentId, ServerConfig>;
  readonly refused: ReadonlySet<string>;
  readonly resolve?: MessageResolver;
}): MobileSpatialTopology {
  const resolve = input.resolve ?? m;
  const remoteLabel = controlServerLabel(input.status?.tailscale.control_url ?? "");

  const lanPeers: MobileMachineNode[] = [];
  const remotePeers: MobileMachineNode[] = [];
  const liveUnknownPeers: MobileMachineNode[] = [];
  const attentionPeers: MobileMachineNode[] = [];
  const offlinePeers: MobileMachineNode[] = [];
  const all: MobileMachineNode[] = [];

  for (const row of input.rows) {
    const own = ownEntry(input.entries, row);
    const ownedEnvId =
      row.state.kind === "registered" && own !== undefined ? row.state.environmentId : null;
    const summary = ownedEnvId !== null ? input.summaries.get(ownedEnvId) : undefined;
    const skew = own?.versionSkew;
    const serverConfig = ownedEnvId !== null ? (input.serverConfigs.get(ownedEnvId) ?? null) : null;
    const refused = input.refused.has(row.instanceId);

    const classified = classifyMachineNode({
      row,
      status: input.status,
      own,
      summary,
      skew,
      refused,
      remoteLabel,
      resolve,
    });

    const node: MobileMachineNode = {
      row,
      summary,
      skew,
      hasOwnRegistration: own !== undefined,
      refused,
      look: { icon: resolveMachineIcon(serverConfig), badge: resolveMachineBadge(serverConfig) },
      ...classified,
    };

    all.push(node);
    switch (node.mapZone) {
      case "lan":
        lanPeers.push(node);
        break;
      case "remote":
        remotePeers.push(node);
        break;
      case "live_unknown":
        liveUnknownPeers.push(node);
        break;
      case "attention":
        attentionPeers.push(node);
        break;
      case "offline":
        offlinePeers.push(node);
        break;
    }
  }

  return {
    lanPeers,
    remotePeers,
    liveUnknownPeers,
    attentionPeers,
    offlinePeers,
    all,
  };
}

export interface MachineDetailTarget {
  readonly node: MobileMachineNode | undefined;
  readonly deletingRetired: RetiredRow | undefined;
  readonly legacyEnvironment: ConnectedEnvironmentSummary | undefined;
  readonly resolvedEnvironmentId: EnvironmentId | null;
}

/**
 * Resolves the target for Machine detail with strict ownership and mid-Forget protection:
 * instance-keyed routes never fall back to an unowned environment, and `deletingRetired`
 * is checked before any legacy fallback.
 */
export function resolveMachineDetailTarget(input: {
  readonly instanceId?: string;
  readonly environmentId?: EnvironmentId;
  readonly topology: MobileSpatialTopology;
  readonly retired: readonly RetiredRow[];
  readonly connectedEnvironments: readonly ConnectedEnvironmentSummary[];
}): MachineDetailTarget {
  const { instanceId, environmentId, topology, retired, connectedEnvironments } = input;
  const isInstanceKeyed = instanceId !== undefined;

  const node = isInstanceKeyed
    ? topology.all.find((candidate) => candidate.row.instanceId === instanceId)
    : environmentId !== undefined
      ? topology.all.find(
          (candidate) =>
            candidate.row.state.kind === "registered" &&
            candidate.hasOwnRegistration &&
            candidate.row.state.environmentId === environmentId,
        )
      : undefined;

  const deletingRetired =
    node === undefined
      ? retired.find(
          (candidate) =>
            candidate.deleting === true &&
            (isInstanceKeyed
              ? candidate.instanceId === instanceId
              : environmentId !== undefined && candidate.environmentId === environmentId),
        )
      : undefined;

  const legacyEnvironment =
    !isInstanceKeyed &&
    node === undefined &&
    deletingRetired === undefined &&
    environmentId !== undefined
      ? connectedEnvironments.find((entry) => entry.environmentId === environmentId)
      : undefined;

  const resolvedEnvironmentId: EnvironmentId | null =
    node !== undefined
      ? node.row.state.kind === "registered" && node.hasOwnRegistration
        ? node.row.state.environmentId
        : null
      : legacyEnvironment !== undefined
        ? legacyEnvironment.environmentId
        : null;

  return { node, deletingRetired, legacyEnvironment, resolvedEnvironmentId };
}

/** Strict Pair again gate: `afterReset` applies ONLY when `row.paired === false`. */
export function canOfferPairAgain(node: MobileMachineNode): boolean {
  const { row, refused } = node;
  const state = row.state;
  const refusedLive =
    refused && state.kind === "registered" && state.enabled && row.paired !== false;
  return (
    refusedLive ||
    state.kind === "denied" ||
    (state.kind === "registered" && row.paired === false && row.afterReset === true)
  );
}
