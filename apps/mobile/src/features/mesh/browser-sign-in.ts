import { useEffect, useEffectEvent, useSyncExternalStore } from "react";

import { NoliMesh } from "../../../modules/noli-mesh";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import {
  claimBrowserHandoff,
  clearBrowserOpenError,
  enterMeshFlow,
  getBrowserSignInSnapshot,
  openMeshSignInUrlWithOpener,
  registerBrowserSignInIntent,
  subscribeBrowserSignIn,
} from "./browser-sign-in-store";
import type { RemoteStage } from "./stage";

export {
  BROWSER_SIGN_IN_TTL_MS,
  activeMeshFlowCount,
  cancelBrowserSignIn,
  claimBrowserHandoff,
  clearBrowserOpenError,
  currentFlowEpoch,
  enterMeshFlow,
  getBrowserSignInSnapshot,
  onMeshFlowExit,
  resetBrowserSignInStoreForTest,
  subscribeBrowserSignIn,
  type BrowserOpenErrorState,
  type BrowserSignInSnapshot,
  type StoredBrowserSignIn,
} from "./browser-sign-in-store";

/** Registers browser sign-in intent, defaulting `registeredSeq` to `NoliMesh.latest()?.seq`. */
export function registerBrowserSignIn(
  targetControlUrl: string,
  previousControlUrl: string,
  options?: {
    readonly expectedEpoch?: number;
    readonly registeredSeq?: string | null;
    readonly nowMs?: number;
  },
): number | null {
  const registeredSeq =
    options !== undefined && "registeredSeq" in options
      ? (options.registeredSeq ?? null)
      : (NoliMesh.latest()?.seq ?? null);
  return registerBrowserSignInIntent(targetControlUrl, previousControlUrl, {
    ...options,
    registeredSeq,
  });
}

/** Opens a validated sign-in URL in the system browser with epoch and generation fencing. */
export function openMeshSignInUrl(url: string, controlUrl: string): Promise<boolean> {
  return openMeshSignInUrlWithOpener(url, controlUrl, tryOpenExternalUrl);
}

/** Tracks whether an active, visible Mesh screen is currently open. */
export function useMeshFlowLifecycle(active: boolean): void {
  // oxlint-disable-next-line noli/no-unreasoned-state-sync -- tracks active Mesh flow membership so leaving clears pending sign-ins, errors, and notices
  useEffect(() => {
    if (!active) return;
    return enterMeshFlow();
  }, [active]);
}

/**
 * Shared reactive browser sign-in hook across Mesh screens. Only active consumers (`active !== false`)
 * claim URLs so hidden prewarmed split-view tabs never open Safari while another tab is visible.
 */
export function useMeshBrowserSignIn(
  controlUrl: string,
  remote: RemoteStage,
  seq: string | null,
  options?: { readonly active?: boolean },
) {
  const active = options?.active ?? true;
  const snapshot = useSyncExternalStore(subscribeBrowserSignIn, getBrowserSignInSnapshot);
  const browserOpenError =
    snapshot.browserError !== null && snapshot.browserError.controlUrl === controlUrl
      ? snapshot.browserError.message
      : null;

  const openUrl = useEffectEvent((url: string) => {
    void openMeshSignInUrl(url, controlUrl);
  });

  // oxlint-disable-next-line noli/no-unreasoned-state-sync -- atomically claims a ready validated sign-in link once across mounted Mesh screens
  useEffect(() => {
    if (!active || snapshot.pending === null) return;
    const verdict = claimBrowserHandoff({ controlUrl, remote, seq });
    if (verdict.action === "open") {
      openUrl(verdict.url);
    }
  }, [active, snapshot.pending, controlUrl, remote, seq]);

  return {
    pending: snapshot.pending,
    browserOpenError,
    dismissBrowserOpenError: clearBrowserOpenError,
    openSignInUrl: (url: string) => void openMeshSignInUrl(url, controlUrl),
  };
}
