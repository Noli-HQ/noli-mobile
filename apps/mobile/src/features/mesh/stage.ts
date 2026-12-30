import { msg } from "gt-react-native";

import type {
  AuthUrlError,
  LanPermissionState,
  NetworkAvailability,
  NodeStatus,
  StateReset,
} from "../../../modules/noli-mesh";
import { m, type MessageResolver } from "../../i18n/messages";
import { MESH_PRODUCT } from "./product";

/** Why the node did not open: the native error code, and its message for the record. */
export interface StartFailure {
  readonly code: string;
  readonly detail: string | null;
}

/**
 * Where this phone's own Mesh node is (section 7 of .noli-port/PORT-PLAN.md). Each stage is shown
 * on its own, and nothing is inferred beyond what Mesh Core reported.
 */
export type NodeStage =
  | { readonly kind: "starting" }
  /** The node did not open: keys locked, unreadable state, a wrong library. */
  | { readonly kind: "startFailed"; readonly failure: StartFailure }
  | { readonly kind: "networkUnavailable" }
  /** Never joined, or turned off. */
  | { readonly kind: "off" }
  /** `authUrl` is null until the coordination server hands one over. */
  | { readonly kind: "signIn"; readonly authUrl: string | null }
  | { readonly kind: "approval" }
  /** The tailnet requires network flow logs, which Noli Mesh refuses to send. */
  | { readonly kind: "policy"; readonly detail: string | null }
  | { readonly kind: "failed"; readonly detail: string | null }
  /** Stopped while the app is in the background. */
  | { readonly kind: "suspended" }
  /** `warning` is Mesh Core's nonfatal note, such as missing IPv4 addresses. */
  | { readonly kind: "online"; readonly warning: string | null };

export type LanStage =
  | { readonly kind: "off" }
  | { readonly kind: "starting" }
  | { readonly kind: "online" }
  | { readonly kind: "permissionDenied"; readonly canAskAgain: boolean }
  | { readonly kind: "suspended" }
  | { readonly kind: "failed"; readonly detail: string | null };

export type RemoteStage =
  | { readonly kind: "off"; readonly serverLabel: string }
  | { readonly kind: "starting"; readonly serverLabel: string; readonly detail: string | null }
  | {
      readonly kind: "signIn";
      readonly serverLabel: string;
      readonly authUrl: string | null;
      readonly authUrlError: AuthUrlError | null;
      readonly detail: string | null;
    }
  | { readonly kind: "approval"; readonly serverLabel: string }
  | { readonly kind: "policy"; readonly serverLabel: string; readonly detail: string | null }
  | { readonly kind: "failed"; readonly serverLabel: string; readonly detail: string | null }
  | { readonly kind: "suspended"; readonly serverLabel: string }
  | { readonly kind: "online"; readonly serverLabel: string; readonly warning: string | null };

export interface PendingBrowserSignIn {
  readonly id: number;
  readonly targetControlUrl: string;
  readonly previousControlUrl: string;
}

export type BrowserHandoffAction =
  | { readonly action: "idle" }
  | { readonly action: "wait" }
  | { readonly action: "cancel" }
  | { readonly action: "open"; readonly url: string };

/**
 * Pure state machine deciding whether a user-initiated remote browser sign-in should open a
 * validated `auth_url`, keep waiting, or cancel due to server change or error.
 */
export function resolveBrowserHandoff(
  pending: PendingBrowserSignIn | null,
  state: {
    readonly controlUrl: string;
    readonly remote: RemoteStage;
  },
): BrowserHandoffAction {
  if (pending === null) return { action: "idle" };
  const { controlUrl, remote } = state;
  if (controlUrl !== pending.targetControlUrl && controlUrl !== pending.previousControlUrl) {
    return { action: "cancel" };
  }
  if (controlUrl !== pending.targetControlUrl) {
    return { action: "wait" };
  }
  if (
    remote.kind === "failed" ||
    remote.kind === "policy" ||
    remote.kind === "online" ||
    remote.kind === "approval"
  ) {
    return { action: "cancel" };
  }
  if (remote.kind === "starting") {
    return remote.detail !== null ? { action: "cancel" } : { action: "wait" };
  }
  if (remote.kind === "signIn") {
    if (remote.authUrlError !== null || remote.detail !== null) {
      return { action: "cancel" };
    }
    if (remote.authUrl !== null) {
      return { action: "open", url: remote.authUrl };
    }
    return { action: "wait" };
  }
  return { action: "wait" };
}

export interface StageInputs {
  readonly status: NodeStatus | null;
  readonly startFailure: StartFailure | null;
  readonly network: NetworkAvailability;
}

/** Human-readable server label: "Tailscale" for official control plane, or the Headscale host[:port]. */
export function controlServerLabel(controlUrl: string): string {
  if (controlUrl === "") return "Tailscale";
  try {
    return new URL(controlUrl).host || controlUrl;
  } catch {
    return controlUrl.replace(/^https?:\/\//i, "");
  }
}

export function lanStage(
  status: NodeStatus | null,
  lanPermission: LanPermissionState = "undetermined",
  canAskAgain = false,
): LanStage {
  if (status === null) return { kind: "off" };
  // Surface permission denial even when LAN has not yet been enabled (e.g. Android 17+ prompt
  // denied before setLanEnabled(true) runs) so the user always sees recovery actions.
  if (lanPermission === "denied") {
    return { kind: "permissionDenied", canAskAgain };
  }
  if (!status.enabled || !status.lan.enabled) return { kind: "off" };
  switch (status.lan.state) {
    case "disabled":
      return { kind: "off" };
    case "starting":
      return { kind: "starting" };
    case "online":
      return { kind: "online" };
    case "suspended":
    case "suspended_unrecognized":
      return { kind: "suspended" };
    case "error":
      return { kind: "failed", detail: status.lan.error };
  }
}

export function remoteStage(status: NodeStatus | null): RemoteStage {
  const controlUrl = status?.tailscale.control_url ?? "";
  const serverLabel = controlServerLabel(controlUrl);
  if (status === null) return { kind: "off", serverLabel };
  if (!status.enabled || !status.tailscale.enabled) {
    if (status.tailscale.state === "error") {
      return { kind: "failed", serverLabel, detail: status.tailscale.error };
    }
    return { kind: "off", serverLabel };
  }
  switch (status.tailscale.state) {
    case "disabled":
      return { kind: "off", serverLabel };
    case "starting":
      return { kind: "starting", serverLabel, detail: status.tailscale.error };
    case "needs_login":
      return {
        kind: "signIn",
        serverLabel,
        authUrl: status.tailscale.auth_url,
        authUrlError: status.tailscale.auth_url_error ?? null,
        detail: status.tailscale.error,
      };
    case "needs_approval":
      return { kind: "approval", serverLabel };
    case "policy_requires_logs":
      return { kind: "policy", serverLabel, detail: status.tailscale.error };
    case "error":
      return { kind: "failed", serverLabel, detail: status.tailscale.error };
    case "suspended":
      return { kind: "suspended", serverLabel };
    case "online":
      return { kind: "online", serverLabel, warning: status.tailscale.error };
  }
}

export function nodeStage({ status, startFailure, network }: StageInputs): NodeStage {
  // A failed start stands until a start succeeds, even over a status from before it.
  if (startFailure !== null) return { kind: "startFailed", failure: startFailure };
  if (status === null) return { kind: "starting" };
  // A known missing network explains every stage short of online; the stage shows again after.
  if (network === "unavailable" && status.enabled && status.state !== "online") {
    return { kind: "networkUnavailable" };
  }
  switch (status.state) {
    case "disabled":
      return { kind: "off" };
    case "starting":
      return { kind: "starting" };
    case "needs_login":
      return { kind: "signIn", authUrl: status.auth_url };
    case "needs_approval":
      return { kind: "approval" };
    case "policy_requires_logs":
      return { kind: "policy", detail: status.error };
    case "error":
      return { kind: "failed", detail: status.error };
    case "suspended":
    case "suspended_unrecognized":
      return { kind: "suspended" };
    case "online":
      return { kind: "online", warning: status.error };
  }
}

export interface StageCopy {
  readonly title: string;
  readonly body: string;
  /** Mesh Core's own words, shown as they came. */
  readonly detail: string | null;
}

function startFailedCopy(failure: StartFailure, resolve: MessageResolver): StageCopy {
  const detail = failure.detail;
  switch (failure.code) {
    case "key_locked":
      return {
        title: resolve(msg("Unlock this device")),
        body: resolve(
          msg(
            "Noli Mesh keeps its keys in this device's keychain, which is locked. Unlock the device and try again.",
          ),
        ),
        detail,
      };
    case "state_unreadable":
      return {
        title: resolve(msg("Saved state can't be read")),
        body: resolve(
          msg(
            "Noli Mesh's saved state on this device can't be read. Discarding it starts again with a new identity, and you pair your machines again.",
          ),
        ),
        detail,
      };
    case "reset_incomplete":
      return {
        title: resolve(msg("Finish the reset")),
        body: resolve(
          msg(
            "The reset is done, but the old key couldn't be deleted yet. Unlock the device and try again.",
          ),
        ),
        detail,
      };
    case "abi_mismatch":
    case "unsupported":
      return {
        title: resolve(msg`This build can't run ${{ product: MESH_PRODUCT }}`),
        body: resolve(
          msg("Its Noli Mesh library doesn't match the app. Install a matching build."),
        ),
        detail,
      };
    default:
      return {
        title: resolve(msg`${{ product: MESH_PRODUCT }} didn't start`),
        body: resolve(msg("Try again. If it keeps failing, restart the app.")),
        detail,
      };
  }
}

/** What each stage says, for this phone and its configured coordination server. */
export function stageCopy(
  stage: NodeStage,
  phoneName: string | null,
  resolve: MessageResolver = m,
  controlUrl = "",
): StageCopy {
  const phone = phoneName ?? resolve(msg("this device"));
  const server = controlServerLabel(controlUrl);
  const custom = controlUrl !== "";
  switch (stage.kind) {
    case "starting":
      return {
        title: resolve(msg`Starting ${{ product: MESH_PRODUCT }}`),
        body: resolve(
          msg(
            "This device brings up its own Noli Mesh node. No VPN profile or system Tailscale is involved.",
          ),
        ),
        detail: null,
      };
    case "startFailed":
      return startFailedCopy(stage.failure, resolve);
    case "networkUnavailable":
      return {
        title: resolve(msg("No network")),
        body: resolve(
          msg(
            "Connect this device to Wi-Fi or mobile data. Noli Mesh carries on once the network is back.",
          ),
        ),
        detail: null,
      };
    case "off":
      return {
        title: resolve(msg`${{ product: MESH_PRODUCT }} is off`),
        body: resolve(
          msg(
            "Turn on local network access to reach machines nearby, or sign in for remote access from anywhere.",
          ),
        ),
        detail: null,
      };
    case "signIn":
      return {
        title: custom
          ? resolve(msg`Sign in to ${{ server }}`)
          : resolve(msg("Sign in to Tailscale")),
        body:
          stage.authUrl === null
            ? resolve(
                msg`Waiting for ${{ server }}'s sign-in link. If it doesn't come, ask for a new one.`,
              )
            : resolve(
                msg`Sign in with ${{ server }} in the browser, then come back. Noli continues by itself.`,
              ),
        detail: null,
      };
    case "approval":
      return {
        title: custom
          ? resolve(msg("Waiting for server approval"))
          : resolve(msg("Waiting for tailnet approval")),
        body: custom
          ? resolve(msg`Approve ${{ phone }} on ${{ server }}. Noli continues by itself.`)
          : resolve(
              msg`Your tailnet requires an admin to approve new devices. In the Tailscale admin console, open Machines and approve ${{ phone }}. Noli continues by itself.`,
            ),
        detail: null,
      };
    case "policy":
      return {
        title: resolve(msg("Your tailnet requires flow logs")),
        body: resolve(
          msg(
            "The tailnet's policy turns on network flow logging, which Noli Mesh refuses to send. An admin can exclude this device from flow logs, then try again.",
          ),
        ),
        detail: stage.detail,
      };
    case "failed":
      return {
        title: resolve(msg`${{ product: MESH_PRODUCT }} stopped`),
        body: resolve(msg("Noli Mesh hit an error on this device. Try again.")),
        detail: stage.detail,
      };
    case "suspended":
      return {
        title: resolve(msg("Paused")),
        body: resolve(
          msg(
            "Noli Mesh pauses while the app is in the background and resumes when you come back.",
          ),
        ),
        detail: null,
      };
    case "online":
      return {
        title: resolve(msg("Ready to connect")),
        body: resolve(
          msg`${{ phone }} is ready to reach your machines. Each machine approves this device when you pair.`,
        ),
        detail: stage.warning,
      };
  }
}

/** Why Mesh Core replaced this phone's identity, and what follows, until acknowledged. */
export function stateResetCopy(reason: StateReset, resolve: MessageResolver = m): string {
  const why = {
    protected_key_without_state: resolve(
      msg(
        "Noli Mesh's saved state on this device was missing, so it started fresh with a new identity.",
      ),
    ),
    protected_key_missing: resolve(
      msg(
        "This device's protection key was gone, after restoring a backup or reinstalling, so Noli Mesh started fresh with a new identity.",
      ),
    ),
    unprotected_state_discarded: resolve(
      msg(
        "Noli Mesh found state saved without protection and discarded it, so it started fresh with a new identity.",
      ),
    ),
  }[reason];
  return `${why} ${resolve(
    msg(
      "Your machines no longer know this device: pair them again before you start over, so each keeps what this device holds for it. Each keeps this device's old grant until you revoke it there.",
    ),
  )}`;
}
