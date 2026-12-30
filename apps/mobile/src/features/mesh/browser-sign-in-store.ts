import { msg } from "gt-react-native";

import { m } from "../../i18n/messages";
import {
  resolveBrowserHandoff,
  type BrowserHandoffAction,
  type PendingBrowserSignIn,
  type RemoteStage,
} from "./stage";

/** Pending sign-in requests expire after 2 minutes so abandoned sign-ins never open late. */
export const BROWSER_SIGN_IN_TTL_MS = 120_000;

export interface StoredBrowserSignIn extends PendingBrowserSignIn {
  readonly createdAtMs: number;
  /** Snapshot sequence captured before/at command start to avoid self-canceling on stale status. */
  readonly registeredSeq: string | null;
}

export interface BrowserOpenErrorState {
  readonly controlUrl: string;
  readonly message: string;
}

export interface BrowserSignInSnapshot {
  readonly pending: StoredBrowserSignIn | null;
  readonly browserError: BrowserOpenErrorState | null;
  readonly activeMeshFlowCount: number;
  readonly flowEpoch: number;
}

export type ExternalUrlOpener = (target: string, kind: "provider-auth") => Promise<boolean>;

const listeners = new Set<() => void>();
const flowExitListeners = new Set<() => void>();

let nextRequestId = 0;
let openAttemptGen = 0;
let expirationTimer: ReturnType<typeof setTimeout> | null = null;
let state: BrowserSignInSnapshot = {
  pending: null,
  browserError: null,
  activeMeshFlowCount: 0,
  flowEpoch: 0,
};

function notify(): void {
  for (const listener of listeners) listener();
}

function clearExpirationTimer(): void {
  if (expirationTimer !== null) {
    clearTimeout(expirationTimer);
    expirationTimer = null;
  }
}

function setState(next: BrowserSignInSnapshot): void {
  state = next;
  notify();
}

function scheduleExpiration(requestId: number, ttlMs: number): void {
  clearExpirationTimer();
  expirationTimer = setTimeout(() => {
    expirationTimer = null;
    if (state.pending?.id !== requestId) return;
    openAttemptGen += 1;
    setState({ ...state, pending: null, browserError: null });
  }, ttlMs);
}

/** Registers a callback run whenever `activeMeshFlowCount` transitions `1 -> 0`. */
export function onMeshFlowExit(listener: () => void): () => void {
  flowExitListeners.add(listener);
  return () => {
    flowExitListeners.delete(listener);
  };
}

export function currentFlowEpoch(): number {
  return state.flowEpoch;
}

export function activeMeshFlowCount(): number {
  return state.activeMeshFlowCount;
}

export function getBrowserSignInSnapshot(): BrowserSignInSnapshot {
  return state;
}

export function subscribeBrowserSignIn(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Increments active Mesh flow count; returns its matching leave function. */
export function enterMeshFlow(): () => void {
  let active = true;
  setState({ ...state, activeMeshFlowCount: state.activeMeshFlowCount + 1 });
  return () => {
    if (!active) return;
    active = false;
    const nextCount = Math.max(0, state.activeMeshFlowCount - 1);
    if (nextCount === 0) {
      clearExpirationTimer();
      openAttemptGen += 1;
      setState({
        pending: null,
        browserError: null,
        activeMeshFlowCount: 0,
        flowEpoch: state.flowEpoch + 1,
      });
      for (const listener of flowExitListeners) listener();
    } else {
      setState({ ...state, activeMeshFlowCount: nextCount });
    }
  };
}

/**
 * Registers user-initiated browser sign-in intent. Drops registration without touching
 * `openAttemptGen` or `browserError` when no Mesh flow is active or `expectedEpoch` is stale.
 */
export function registerBrowserSignInIntent(
  targetControlUrl: string,
  previousControlUrl: string,
  options?: {
    readonly expectedEpoch?: number;
    readonly registeredSeq?: string | null;
    readonly nowMs?: number;
  },
): number | null {
  if (state.activeMeshFlowCount === 0) return null;
  if (options?.expectedEpoch !== undefined && options.expectedEpoch !== state.flowEpoch) {
    return null;
  }
  const nowMs = options?.nowMs ?? Date.now();
  const registeredSeq = options?.registeredSeq ?? null;
  nextRequestId += 1;
  const id = nextRequestId;
  openAttemptGen += 1;
  setState({
    ...state,
    pending: {
      id,
      targetControlUrl,
      previousControlUrl,
      createdAtMs: nowMs,
      registeredSeq,
    },
    browserError: null,
  });
  scheduleExpiration(id, BROWSER_SIGN_IN_TTL_MS);
  return id;
}

/**
 * Cancels pending browser sign-in intent and bumps `openAttemptGen`.
 * Scoped `requestId` only clears when `pending.id === requestId`.
 */
export function cancelBrowserSignIn(requestId?: number | null): void {
  if (requestId === null) return;
  if (requestId !== undefined && state.pending?.id !== requestId) return;
  clearExpirationTimer();
  openAttemptGen += 1;
  setState({
    ...state,
    pending: null,
    browserError: null,
  });
}

export function clearBrowserOpenError(): void {
  if (state.browserError === null) return;
  setState({ ...state, browserError: null });
}

/**
 * Atomically inspects and claims a ready browser handoff (clearing `pending` synchronously).
 * Downgrades `"cancel"` to `"wait"` while `seq === registeredSeq` so pre-command snapshots never self-cancel.
 */
export function claimBrowserHandoff(
  input: {
    readonly controlUrl: string;
    readonly remote: RemoteStage;
    readonly seq: string | null;
  },
  nowMs = Date.now(),
): BrowserHandoffAction {
  const pending = state.pending;
  if (pending === null) return { action: "idle" };
  if (nowMs - pending.createdAtMs > BROWSER_SIGN_IN_TTL_MS) {
    clearExpirationTimer();
    setState({ ...state, pending: null });
    return { action: "cancel" };
  }
  const verdict = resolveBrowserHandoff(pending, {
    controlUrl: input.controlUrl,
    remote: input.remote,
  });
  if (verdict.action === "cancel") {
    if (pending.registeredSeq !== null && input.seq === pending.registeredSeq) {
      return { action: "wait" };
    }
    clearExpirationTimer();
    setState({ ...state, pending: null });
    return verdict;
  }
  if (verdict.action === "open") {
    clearExpirationTimer();
    setState({ ...state, pending: null });
    return verdict;
  }
  return verdict;
}

/**
 * Opens a sign-in URL and fences async error publication by `flowEpoch`, `openAttemptGen`,
 * and `activeMeshFlowCount > 0`.
 */
export function openMeshSignInUrlWithOpener(
  url: string,
  controlUrl: string,
  opener: ExternalUrlOpener,
): Promise<boolean> {
  const openEpoch = state.flowEpoch;
  openAttemptGen += 1;
  const attemptId = openAttemptGen;
  if (state.browserError !== null) {
    setState({ ...state, browserError: null });
  }
  return opener(url, "provider-auth").then((opened) => {
    if (
      !opened &&
      openEpoch === state.flowEpoch &&
      attemptId === openAttemptGen &&
      state.activeMeshFlowCount > 0
    ) {
      setState({
        ...state,
        browserError: {
          controlUrl,
          message: m(msg("The browser did not open.")),
        },
      });
    }
    return opened;
  });
}

/** Resets store state for deterministic unit tests. */
export function resetBrowserSignInStoreForTest(): void {
  clearExpirationTimer();
  nextRequestId = 0;
  openAttemptGen = 0;
  state = {
    pending: null,
    browserError: null,
    activeMeshFlowCount: 0,
    flowEpoch: 0,
  };
  notify();
}
