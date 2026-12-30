import { activeMeshFlowCount, currentFlowEpoch, onMeshFlowExit } from "./browser-sign-in-store";
import { describeProblem, type MeshAction, type Problem } from "./problems";
import type { LanStage } from "./stage";

/* ─── Shared Mesh command store (survives stack pops; fenced by flowEpoch) ─── */

export interface CommandStoreState {
  readonly busy: MeshAction | null;
  readonly problem: Problem | null;
}

const commandListeners = new Set<() => void>();
let commandInFlight = false;
let commandState: CommandStoreState = { busy: null, problem: null };

function notifyCommands(): void {
  for (const listener of commandListeners) listener();
}

function setCommandState(next: CommandStoreState): void {
  commandState = next;
  notifyCommands();
}

export function clearMeshProblem(): void {
  if (commandState.problem === null) return;
  setCommandState({ ...commandState, problem: null });
}

export async function runSharedMeshCommand(
  action: MeshAction,
  work: () => Promise<unknown>,
): Promise<boolean> {
  if (commandInFlight) return false;
  commandInFlight = true;
  const startEpoch = currentFlowEpoch();
  setCommandState({ busy: action, problem: null });
  const ok = await Promise.resolve()
    .then(work)
    .then(
      () => true,
      (error: unknown) => {
        if (startEpoch === currentFlowEpoch()) {
          setCommandState({ busy: action, problem: describeProblem(action, error) });
        }
        return false;
      },
    );
  commandInFlight = false;
  setCommandState({ ...commandState, busy: null });
  return ok;
}

export function getMeshCommandsSnapshot(): CommandStoreState {
  return commandState;
}

export function subscribeCommands(listener: () => void): () => void {
  commandListeners.add(listener);
  return () => {
    commandListeners.delete(listener);
  };
}

/* ─── Shared Mesh notice store (for parent screen after Forget returns to Noli Mesh) ─── */

const noticeListeners = new Set<() => void>();
let meshNotice: string | null = null;

function notifyNotice(): void {
  for (const listener of noticeListeners) listener();
}

export function postMeshNotice(message: string, expectedEpoch?: number): void {
  if (activeMeshFlowCount() === 0) return;
  if (expectedEpoch !== undefined && expectedEpoch !== currentFlowEpoch()) return;
  meshNotice = message;
  notifyNotice();
}

export function dismissMeshNotice(): void {
  if (meshNotice === null) return;
  meshNotice = null;
  notifyNotice();
}

export function getMeshNoticeSnapshot(): string | null {
  return meshNotice;
}

export function subscribeNotice(listener: () => void): () => void {
  noticeListeners.add(listener);
  return () => {
    noticeListeners.delete(listener);
  };
}

/* ─── Shared Android 17+ local-network permission denial store ─── */

export interface LocalPermissionDenial {
  readonly canAskAgain: boolean;
}

const permissionDenialListeners = new Set<() => void>();
let localPermissionDenial: LocalPermissionDenial | null = null;

function notifyPermissionDenial(): void {
  for (const listener of permissionDenialListeners) listener();
}

export function setLocalPermissionDenial(next: LocalPermissionDenial | null): void {
  if (
    localPermissionDenial === next ||
    (localPermissionDenial !== null &&
      next !== null &&
      localPermissionDenial.canAskAgain === next.canAskAgain)
  ) {
    return;
  }
  localPermissionDenial = next;
  notifyPermissionDenial();
}

export function getLocalPermissionDenial(): LocalPermissionDenial | null {
  return localPermissionDenial;
}

export function subscribePermissionDenial(listener: () => void): () => void {
  permissionDenialListeners.add(listener);
  return () => {
    permissionDenialListeners.delete(listener);
  };
}

/** Combines native LAN stage with local Android 17+ denial state using the stricter `canAskAgain`. */
export function resolveEffectiveLanStage(
  lan: LanStage,
  denial: LocalPermissionDenial | null,
): LanStage {
  if (denial !== null && (lan.kind === "off" || lan.kind === "permissionDenied")) {
    return {
      kind: "permissionDenied",
      canAskAgain:
        lan.kind === "permissionDenied"
          ? lan.canAskAgain && denial.canAskAgain
          : denial.canAskAgain,
    };
  }
  return lan;
}

// Clear stale errors and notices whenever the user leaves all active Mesh screens
// (keeping `commandInFlight` / `busy` intact until any running command settles).
onMeshFlowExit(() => {
  clearMeshProblem();
  dismissMeshNotice();
});

export function resetMeshStoresForTest(): void {
  commandInFlight = false;
  commandState = { busy: null, problem: null };
  notifyCommands();
  meshNotice = null;
  notifyNotice();
  localPermissionDenial = null;
  notifyPermissionDenial();
}
