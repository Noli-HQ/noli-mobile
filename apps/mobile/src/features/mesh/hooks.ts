import {
  type AtomCommandResult,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@noli/client-runtime/state/runtime";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import {
  type LanPermissionState,
  type NetworkAvailability,
  type NodeStatus,
  NoliMesh,
  NoliMeshLanPermission,
  NoliMeshNetwork,
  useMeshStatus,
} from "../../../modules/noli-mesh";
import { startMesh } from "../../connection/mesh/machines";
import { appAtomRegistry } from "../../state/atom-registry";
import { describeProblem, type MeshAction, problemCode, type Problem } from "./problems";
import {
  type LanStage,
  type NodeStage,
  type RemoteStage,
  lanStage,
  nodeStage,
  remoteStage,
  type StartFailure,
} from "./stage";

/** An atom command's value, or its failure thrown, for `useMeshCommands().run`. */
export async function settled<A, E>(pending: Promise<AtomCommandResult<A, E>>): Promise<A> {
  const result = await pending;
  if (result._tag === "Success") return result.value;
  throw squashAtomCommandFailure(result);
}

export interface MeshCommands {
  /** The command in flight, if any: one at a time. */
  readonly busy: MeshAction | null;
  readonly problem: Problem | null;
  /** Runs `work` unless another command is in flight; resolves whether it succeeded. */
  readonly run: (action: MeshAction, work: () => Promise<unknown>) => Promise<boolean>;
  readonly dismiss: () => void;
}

/** Runs the user's Mesh commands one at a time and keeps the last failure, described. */
export function useMeshCommands(): MeshCommands {
  const [busy, setBusy] = useState<MeshAction | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const inFlight = useRef(false);
  const run = async (action: MeshAction, work: () => Promise<unknown>) => {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(action);
    setProblem(null);
    const ok = await Promise.resolve()
      .then(work)
      .then(
        () => true,
        (error: unknown) => {
          setProblem(describeProblem(action, error));
          return false;
        },
      );
    inFlight.current = false;
    setBusy(null);
    return ok;
  };
  return { busy, problem, run, dismiss: () => setProblem(null) };
}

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
    stage: nodeStage({ status, startFailure: stale ? null : failure, network }),
    lan: resolvedLan,
    lanPermissionRequired: lan.required,
    remote: resolvedRemote,
    network,
    retryStart: startNode,
  };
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
