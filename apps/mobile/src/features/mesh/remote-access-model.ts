import { msg } from "gt-react-native";

import { normalizeControlUrl, type NodeStatus } from "../../../modules/noli-mesh/src/status";
import { m, type MessageResolver } from "../../i18n/messages";
import { controlServerLabel, type RemoteStage } from "./stage";

export type RemoteProvider = "tailscale" | "headscale";

export interface ScopedProviderPick {
  readonly forSaved: RemoteProvider;
  readonly provider: RemoteProvider;
}

export interface ScopedServerDraft {
  readonly forSavedUrl: string;
  readonly value: string;
}

/** Returns a server-scoped input draft, resetting to `fallback` whenever the saved control URL changes. */
export function scopedServerDraft(
  draft: ScopedServerDraft,
  savedControlUrl: string,
  fallback: string,
): string {
  return draft.forSavedUrl === savedControlUrl ? draft.value : fallback;
}

export interface PendingSwitchConfirmation {
  readonly fromUrl: string;
  readonly toUrl: string;
}

export type ProviderCardBadge =
  | { readonly kind: "connected"; readonly label: string }
  | { readonly kind: "signIn"; readonly label: string }
  | { readonly kind: "pending"; readonly label: string }
  | { readonly kind: "starting"; readonly label: string }
  | { readonly kind: "paused"; readonly label: string }
  | { readonly kind: "error"; readonly label: string };

/**
 * Whether remote access currently holds an enrollment (or non-login active/saved remote state)
 * that changing servers would sign out. Covers online, approval, starting, suspended, error,
 * policy_requires_logs, and Mesh-off with remote configured.
 */
export function isServerEnrolled(status: NodeStatus | null): boolean {
  return status !== null && status.tailscale.enabled && status.tailscale.state !== "needs_login";
}

/** Non-destructive sign-out is available whenever remote access is configured/enabled, even if Mesh is off. */
export function canSignOutRemoteAccess(status: NodeStatus | null): boolean {
  return status !== null && status.tailscale.enabled;
}

export function validateHeadscaleUrlDraft(
  draft: string,
  resolve: MessageResolver = m,
): { readonly canonical: string | null; readonly error: string | null } {
  if (draft.trim() === "") {
    return { canonical: null, error: null };
  }
  try {
    const canonical = normalizeControlUrl(draft);
    if (canonical === "") {
      return {
        canonical: null,
        error: resolve(msg("That URL is official Tailscale. Choose Tailscale above instead.")),
      };
    }
    return { canonical, error: null };
  } catch {
    return {
      canonical: null,
      error: resolve(msg("Must use https:// with no path, credentials, or loopback address.")),
    };
  }
}

export function validatePreAuthKeyDraft(
  draft: string,
  resolve: MessageResolver = m,
): { readonly trimmed: string; readonly error: string | null } {
  const trimmed = draft.trim();
  if (trimmed === "") return { trimmed, error: null };
  if (trimmed.startsWith("tskey-client-")) {
    return {
      trimmed,
      error: resolve(
        msg("OAuth client secrets (tskey-client-) are not supported. Use a pre-auth key."),
      ),
    };
  }
  if (trimmed.length > 512 || /[\x00-\x20\x7f]/.test(trimmed)) {
    return {
      trimmed,
      error: resolve(msg("Pre-auth key contains invalid characters.")),
    };
  }
  return { trimmed, error: null };
}

export function activeProviderBadge(
  status: NodeStatus | null,
  remote: RemoteStage,
  resolve: MessageResolver = m,
): ProviderCardBadge | null {
  if (status === null) return null;
  switch (remote.kind) {
    case "online":
      return { kind: "connected", label: resolve(msg("Connected")) };
    case "signIn":
      return { kind: "signIn", label: resolve(msg("Sign in")) };
    case "approval":
      return { kind: "pending", label: resolve(msg("Pending")) };
    case "starting":
      return { kind: "starting", label: resolve(msg("Starting")) };
    case "suspended":
      return { kind: "paused", label: resolve(msg("Paused")) };
    case "policy":
    case "failed":
      return { kind: "error", label: resolve(msg("Error")) };
    case "off":
      return null;
  }
}

export interface RemoteAccessModel {
  readonly currentControlUrl: string;
  readonly currentLabel: string;
  readonly savedProvider: RemoteProvider;
  readonly activeProvider: RemoteProvider;
  readonly normalizedHeadscaleTarget: string | null;
  readonly urlError: string | null;
  readonly targetControlUrl: string | null;
  readonly serverChanged: boolean;
  readonly hasUnsavedHeadscaleUrl: boolean;
  readonly enrolled: boolean;
  readonly meshOffWhileEnrolled: boolean;
  readonly needsSwitchConfirmation: boolean;
  readonly confirmationActive: boolean;
  readonly showAuthControls: boolean;
  readonly showPreAuthKeyForm: boolean;
  readonly authDisabled: boolean;
  readonly canSaveHeadscaleServer: boolean;
  readonly canSwitchToTailscale: boolean;
  readonly canSignOutRemote: boolean;
  readonly keyTrimmed: string;
  readonly keyError: string | null;
  readonly canConnectWithKey: boolean;
  readonly cardBadge: ProviderCardBadge | null;
}

/**
 * Pure state machine for the "Tailscale or Headscale" selector.
 * Gates auth controls until saved server matches selection and binds switch confirmation to `(fromUrl, toUrl)`.
 */
export function deriveRemoteAccessModel(input: {
  readonly status: NodeStatus | null;
  readonly remote: RemoteStage;
  readonly busy: boolean;
  readonly picked: ScopedProviderPick | null;
  readonly headscaleUrlDraft: string;
  readonly authKeyDraft: string;
  readonly pendingConfirmation: PendingSwitchConfirmation | null;
  readonly resolve?: MessageResolver;
}): RemoteAccessModel {
  const resolve = input.resolve ?? m;
  const { status, remote, busy, picked, headscaleUrlDraft, authKeyDraft, pendingConfirmation } =
    input;

  const currentControlUrl = status?.tailscale.control_url ?? "";
  const currentLabel = controlServerLabel(currentControlUrl);
  const savedProvider: RemoteProvider = currentControlUrl === "" ? "tailscale" : "headscale";
  const activeProvider: RemoteProvider =
    picked !== null && picked.forSaved === savedProvider ? picked.provider : savedProvider;

  const { canonical: normalizedHeadscaleTarget, error: urlError } = validateHeadscaleUrlDraft(
    headscaleUrlDraft,
    resolve,
  );

  const targetControlUrl: string | null =
    activeProvider === "tailscale" ? "" : normalizedHeadscaleTarget;
  const serverChanged = targetControlUrl !== null && targetControlUrl !== currentControlUrl;

  const hasUnsavedHeadscaleUrl =
    savedProvider === "headscale" &&
    activeProvider === "headscale" &&
    (normalizedHeadscaleTarget === null || normalizedHeadscaleTarget !== currentControlUrl);

  const enrolled = isServerEnrolled(status);
  const meshOffWhileEnrolled = status !== null && !status.enabled && enrolled;

  const needsSwitchConfirmation = enrolled && serverChanged;
  const confirmationActive =
    needsSwitchConfirmation &&
    pendingConfirmation !== null &&
    pendingConfirmation.fromUrl === currentControlUrl &&
    pendingConfirmation.toUrl === targetControlUrl;

  const showAuthControls = activeProvider === savedProvider && status !== null;
  const showPreAuthKeyForm =
    showAuthControls &&
    !meshOffWhileEnrolled &&
    remote.kind !== "online" &&
    remote.kind !== "approval";

  const authDisabled = busy || hasUnsavedHeadscaleUrl || status === null;

  const { trimmed: keyTrimmed, error: keyError } = validatePreAuthKeyDraft(authKeyDraft, resolve);
  const canConnectWithKey =
    showPreAuthKeyForm && !authDisabled && keyError === null && keyTrimmed !== "";

  const canSaveHeadscaleServer =
    !busy &&
    status !== null &&
    activeProvider === "headscale" &&
    normalizedHeadscaleTarget !== null &&
    urlError === null &&
    serverChanged;

  const canSwitchToTailscale =
    !busy && status !== null && savedProvider === "headscale" && activeProvider === "tailscale";

  return {
    currentControlUrl,
    currentLabel,
    savedProvider,
    activeProvider,
    normalizedHeadscaleTarget,
    urlError,
    targetControlUrl,
    serverChanged,
    hasUnsavedHeadscaleUrl,
    enrolled,
    meshOffWhileEnrolled,
    needsSwitchConfirmation,
    confirmationActive,
    showAuthControls,
    showPreAuthKeyForm,
    authDisabled,
    canSaveHeadscaleServer,
    canSwitchToTailscale,
    canSignOutRemote: canSignOutRemoteAccess(status),
    keyTrimmed,
    keyError,
    canConnectWithKey,
    cardBadge: activeProviderBadge(status, remote, resolve),
  };
}
