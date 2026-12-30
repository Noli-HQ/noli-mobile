import { useAtomValue } from "@effect/atom-react";
import {
  type AtomCommandResult,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@noli/client-runtime/state/runtime";
import { useGT, useMessages } from "gt-react-native";
import { useEffect, useState, useSyncExternalStore } from "react";
import { AppState, Linking, PermissionsAndroid, Platform } from "react-native";

import {
  type LanPermissionState,
  type NetworkAvailability,
  type NodeStatus,
  NoliMesh,
  NoliMeshLanPermission,
  NoliMeshNetwork,
  useMeshStatus,
} from "../../../modules/noli-mesh";
import { environmentCatalog } from "../../connection/catalog";
import {
  deniedMachinesAtom,
  forgettingBindingsAtom,
  pendingMachinesAtom,
  setLanEnabledMesh,
  startMesh,
  storedMachinesAtom,
} from "../../connection/mesh/machines";
import { appAtomRegistry } from "../../state/atom-registry";
import { useServerConfigs } from "../../state/entities";
import { useAtomCommand } from "../../state/use-atom-command";
import { useWorkspaceEnvironments } from "../../state/workspace";
import { meshMachines } from "./machine-list";
import {
  clearMeshProblem,
  dismissMeshNotice,
  getLocalPermissionDenial,
  getMeshCommandsSnapshot,
  getMeshNoticeSnapshot,
  resolveEffectiveLanStage,
  runSharedMeshCommand,
  setLocalPermissionDenial,
  subscribeCommands,
  subscribeNotice,
  subscribePermissionDenial,
} from "./mesh-flow-stores";
import { buildMobileSpatialTopology } from "./mesh-map";
import { type MeshAction, problemCode, type Problem } from "./problems";
import {
  type LanStage,
  type NodeStage,
  type RemoteStage,
  lanStage,
  nodeStage,
  remoteStage,
  type StartFailure,
} from "./stage";

const ANDROID_ACCESS_LOCAL_NETWORK = "android.permission.ACCESS_LOCAL_NETWORK" as Parameters<
  typeof PermissionsAndroid.request
>[0];

/** An atom command's value, or its failure thrown, for `useMeshCommands().run`. */
export async function settled<A, E>(pending: Promise<AtomCommandResult<A, E>>): Promise<A> {
  const result = await pending;
  if (result._tag === "Success") return result.value;
  throw squashAtomCommandFailure(result);
}

export interface MeshCommands {
  /** The command in flight, if any: one at a time across all Mesh screens. */
  readonly busy: MeshAction | null;
  readonly problem: Problem | null;
  /** Runs `work` unless another command is in flight; resolves whether it succeeded. */
  readonly run: (action: MeshAction, work: () => Promise<unknown>) => Promise<boolean>;
  readonly dismiss: () => void;
}

export {
  clearMeshProblem,
  dismissMeshNotice,
  getLocalPermissionDenial,
  getMeshCommandsSnapshot,
  getMeshNoticeSnapshot,
  postMeshNotice,
  resolveEffectiveLanStage,
  resetMeshStoresForTest,
  runSharedMeshCommand,
  setLocalPermissionDenial,
  type LocalPermissionDenial,
} from "./mesh-flow-stores";

/** Runs the user's Mesh commands one at a time across all Mesh screens, keeping the last failure. */
export function useMeshCommands(): MeshCommands {
  const snapshot = useSyncExternalStore(subscribeCommands, getMeshCommandsSnapshot);
  return {
    busy: snapshot.busy,
    problem: snapshot.problem,
    run: runSharedMeshCommand,
    dismiss: clearMeshProblem,
  };
}

export function useMeshNotice(): {
  readonly notice: string | null;
  readonly dismiss: () => void;
} {
  const notice = useSyncExternalStore(subscribeNotice, getMeshNoticeSnapshot);
  return { notice, dismiss: dismissMeshNotice };
}

/** Shared Local network switch logic, Android 17+ permission prompt, and Settings return recovery. */
export function useLocalNetworkToggle(view: NodeView, commands: MeshCommands) {
  const setLanEnabled = useAtomCommand(setLanEnabledMesh, "mesh set lan enabled");
  const denial = useSyncExternalStore(subscribePermissionDenial, getLocalPermissionDenial);
  const effectiveLan = resolveEffectiveLanStage(view.lan, denial);

  // oxlint-disable-next-line noli/no-unreasoned-state-sync -- clears Android local-network denial banner automatically when the user grants permission in System Settings and returns
  useEffect(() => {
    if (Platform.OS !== "android" || denial === null) return;
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState !== "active") return;
      void PermissionsAndroid.check(ANDROID_ACCESS_LOCAL_NETWORK)
        .then((granted) => {
          if (granted) setLocalPermissionDenial(null);
        })
        .catch(() => undefined);
    });
    return () => subscription.remove();
  }, [denial]);

  const requestAndroidLocalNetworkPermission = async (): Promise<boolean> => {
    if (Platform.OS !== "android" || !view.lanPermissionRequired) {
      setLocalPermissionDenial(null);
      return true;
    }
    try {
      const result = await PermissionsAndroid.request(ANDROID_ACCESS_LOCAL_NETWORK);
      if (result === PermissionsAndroid.RESULTS.GRANTED) {
        setLocalPermissionDenial(null);
        return true;
      }
      setLocalPermissionDenial({
        canAskAgain: result === PermissionsAndroid.RESULTS.DENIED,
      });
      return false;
    } catch {
      return true;
    }
  };

  const toggleLan = (next: boolean) => {
    void commands.run("setLanEnabled", async () => {
      if (next) {
        const granted = await requestAndroidLocalNetworkPermission();
        if (!granted) return;
      } else {
        setLocalPermissionDenial(null);
      }
      await settled(setLanEnabled(next));
    });
  };

  const openLocalNetworkSettings = () => {
    void Linking.openSettings();
  };

  return {
    effectiveLan,
    toggleLan,
    openLocalNetworkSettings,
  };
}

/* ─── Node startup & view ─── */

/**
 * One `startMesh` at a time for the whole app, and why the last one failed, with the status
 * snapshot that was newest then: a newer one means the node runs after all.
 */
const starts = {
  failure: null as (StartFailure & { readonly seq: string | null }) | null,
  attempt: null as Promise<void> | null,
  attempted: false,
  listeners: new Set<() => void>(),
};

function startNode(): Promise<void> {
  if (starts.attempt !== null) return starts.attempt;
  starts.attempted = true;
  const seq = NoliMesh.latest()?.seq ?? null;
  const attempt = settled(runAtomCommand(appAtomRegistry, startMesh, undefined))
    .then(
      () => {
        starts.failure = null;
      },
      (error: unknown) => {
        const detail = error instanceof Error ? error.message : null;
        starts.failure = { code: problemCode(error) ?? "internal", detail, seq };
      },
    )
    .finally(() => {
      starts.attempt = null;
      for (const listener of starts.listeners) listener();
    });
  starts.attempt = attempt;
  return attempt;
}

const subscribeStarts = (listener: () => void) => {
  starts.listeners.add(listener);
  return () => {
    starts.listeners.delete(listener);
  };
};

/** The device network as the Mesh module last heard it, read again on each change and return. */
function useMeshNetwork(active: boolean): NetworkAvailability {
  const [network, setNetwork] = useState<NetworkAvailability>("unknown");
  // oxlint-disable-next-line noli/no-unreasoned-state-sync -- follows the native module's network reports while the node is short of online
  useEffect(() => {
    if (!active) return;
    let live = true;
    const read = () => {
      NoliMesh.diagnostics().then(
        (diagnostics) => live && setNetwork(diagnostics.network),
        () => live && setNetwork("unknown"),
      );
    };
    read();
    const stopNetwork = NoliMeshNetwork.subscribe(read);
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") read();
    });
    return () => {
      live = false;
      stopNetwork();
      appState.remove();
    };
  }, [active]);
  return network;
}

function useLanPermission(active: boolean): {
  readonly status: LanPermissionState;
  readonly canAskAgain: boolean;
  readonly required: boolean;
} {
  const [state, setState] = useState<{
    readonly status: LanPermissionState;
    readonly canAskAgain: boolean;
    readonly required: boolean;
  }>({ status: "undetermined", canAskAgain: false, required: false });
  // oxlint-disable-next-line noli/no-unreasoned-state-sync -- follows native local-network permission changes and foreground return
  useEffect(() => {
    if (!active) return;
    let live = true;
    const read = () => {
      NoliMesh.diagnostics().then(
        (diagnostics) => {
          if (!live) return;
          setState((prev) => ({
            status: diagnostics.lanPermission ?? prev.status,
            canAskAgain: diagnostics.lanPermissionCanAskAgain ?? prev.canAskAgain,
            required: diagnostics.lanPermissionRequired ?? prev.required,
          }));
        },
        () => undefined,
      );
    };
    read();
    const stop = NoliMeshLanPermission.subscribe((event) => {
      if (live) {
        setState((prev) => ({
          ...prev,
          status: event.status,
          canAskAgain: event.canAskAgain ?? prev.canAskAgain,
        }));
      }
    });
    const appState = AppState.addEventListener("change", (next) => {
      if (next === "active") read();
    });
    return () => {
      live = false;
      stop();
      appState.remove();
    };
  }, [active]);
  return state;
}

export interface NodeView {
  readonly status: NodeStatus | null;
  readonly seq: string | null;
  readonly stage: NodeStage;
  readonly lan: LanStage;
  readonly lanPermissionRequired: boolean;
  readonly remote: RemoteStage;
  readonly network: NetworkAvailability;
  /** Opens the node again after a failed start. */
  readonly retryStart: () => Promise<void>;
}

/** This phone's node as Settings and the pairing flow see it; opening either opens the node. */
export function useNodeView(): NodeView {
  const snapshot = useMeshStatus();
  const failure = useSyncExternalStore(subscribeStarts, () => starts.failure);
  // oxlint-disable-next-line noli/no-unreasoned-state-sync -- opens the native Mesh node once per app when a Mesh screen first shows
  useEffect(() => {
    if (!starts.attempted) void startNode();
  }, []);
  const status = snapshot?.status ?? null;
  const seq = snapshot?.seq ?? null;
  const lan = useLanPermission(status !== null);
  const resolvedLan = lanStage(status, lan.status, lan.canAskAgain);
  const resolvedRemote = remoteStage(status);
  const watchNetwork =
    status === null ||
    (status.lan.enabled && resolvedLan.kind !== "online") ||
    (status.tailscale.enabled && resolvedRemote.kind !== "online") ||
    status.state !== "online";
  const network = useMeshNetwork(watchNetwork);
  const stale = failure !== null && snapshot !== null && snapshot.seq !== failure.seq;
  return {
    status,
    seq,
    stage: nodeStage({ status, startFailure: stale ? null : failure, network }),
    lan: resolvedLan,
    lanPermissionRequired: lan.required,
    remote: resolvedRemote,
    network,
    retryStart: startNode,
  };
}

/**
 * Pure topology selector combining Mesh status, catalog entries, stored/pending/denied/forgetting
 * state, workspace summaries, and server configs. Performs NO side-effect discovery.
 */
export function useMeshTopologyData(status: NodeStatus | null) {
  const resolve = useMessages();
  const catalog = useAtomValue(environmentCatalog.catalogValueAtom);
  const pending = useAtomValue(pendingMachinesAtom);
  const stored = useAtomValue(storedMachinesAtom);
  const refused = useAtomValue(deniedMachinesAtom);
  const forgetting = useAtomValue(forgettingBindingsAtom);
  const environments = useWorkspaceEnvironments();
  const serverConfigs = useServerConfigs();

  const list = meshMachines({
    status,
    entries: catalog.entries,
    stored,
    pending,
    forgetting,
  });
  const summaries = new Map(
    environments.map((environment) => [environment.environmentId, environment]),
  );
  const topology = buildMobileSpatialTopology({
    status,
    rows: list.machines,
    entries: catalog.entries,
    summaries,
    serverConfigs,
    refused,
    resolve,
  });
  const nameOf = (instanceId: string) =>
    list.machines.find((machine) => machine.instanceId === instanceId)?.name;

  return {
    topology,
    list,
    refused,
    catalog,
    environments,
    summaries,
    nameOf,
  };
}

/**
 * Refreshes remote tailnet presence when the main Noli Mesh map or Connections sheet is active.
 * Never runs on Machine detail mount and never auto-triggers unpaired LAN discovery (`discoverLan`).
 */
export function useRemotePresenceRefresh(status: NodeStatus | null, active: boolean): void {
  const tailscaleOnline = status?.tailscale.state === "online";
  // oxlint-disable-next-line noli/no-unreasoned-state-sync -- tailnet presence comes from remote discovery; unpaired LAN probing stays strictly manual
  useEffect(() => {
    if (active && tailscaleOnline) {
      void NoliMesh.discover().catch(() => {});
    }
  }, [active, tailscaleOnline]);
}

/** Wall-clock milliseconds, ticking each second while mounted: a pairing's countdown. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  // oxlint-disable-next-line noli/no-unreasoned-state-sync -- a one-second timer drives the pairing countdown while a pairing is open
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function useForgetOutcomeMessage() {
  const gt = useGT();
  return {
    registered: (machine: string, outcome: string) =>
      outcome === "takenOver"
        ? gt`Another machine took that environment back meanwhile, so nothing was deleted.`
        : outcome === "moved"
          ? gt`${{ machine }} moved to another environment meanwhile, so nothing was deleted. Forget it again to see what that deletes.`
          : outcome === "changed"
            ? gt`That environment changed meanwhile, so nothing was deleted.`
            : gt`${{ machine }} was forgotten.`,
    unregistered: (machine: string, outcome: string) =>
      outcome === "nowRegistered"
        ? gt`${{ machine }} finished setting up meanwhile, so nothing was done. Forget it again to see what that deletes.`
        : gt`${{ machine }} was forgotten.`,
  };
}
