import { describe, expect, it } from "vite-plus/test";

import type { NodeStatus } from "../../../modules/noli-mesh";
import {
  canSignOutRemoteAccess,
  deriveRemoteAccessModel,
  isServerEnrolled,
  scopedServerDraft,
  validateHeadscaleUrlDraft,
  validatePreAuthKeyDraft,
} from "./remote-access-model";
import { remoteStage } from "./stage";

const makeStatus = (
  tailscale: Partial<NodeStatus["tailscale"]> = {},
  overrides: Partial<NodeStatus> = {},
): NodeStatus => ({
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
    ...tailscale,
  },
  lan: {
    enabled: true,
    state: "online",
    error: null,
  },
  ...overrides,
});

describe("isServerEnrolled & canSignOutRemoteAccess", () => {
  it("treats every enabled non-needs_login remote state as enrolled, including Mesh-off", () => {
    for (const state of [
      "online",
      "needs_approval",
      "starting",
      "suspended",
      "error",
      "policy_requires_logs",
    ] as const) {
      expect(isServerEnrolled(makeStatus({ enabled: true, state }))).toBe(true);
    }
    expect(
      isServerEnrolled(makeStatus({ enabled: true, state: "online" }, { enabled: false })),
    ).toBe(true);
    expect(isServerEnrolled(makeStatus({ enabled: true, state: "needs_login" }))).toBe(false);
    expect(isServerEnrolled(makeStatus({ enabled: false, state: "disabled" }))).toBe(false);
    expect(isServerEnrolled(null)).toBe(false);

    // Non-destructive sign-out stays available whenever tailscale.enabled is true (even if Mesh is off).
    expect(
      canSignOutRemoteAccess(makeStatus({ enabled: true, state: "disabled" }, { enabled: false })),
    ).toBe(true);
    expect(canSignOutRemoteAccess(makeStatus({ enabled: false, state: "disabled" }))).toBe(false);
  });
});

describe("URL & pre-auth key validation guards", () => {
  it("rejects official Tailscale URL in Headscale input and malformed URLs", () => {
    expect(validateHeadscaleUrlDraft("https://controlplane.tailscale.com").error).toMatch(
      /official Tailscale/,
    );
    expect(validateHeadscaleUrlDraft("http://hs.example.com").error).toMatch(/https:\/\//);
    expect(validateHeadscaleUrlDraft("https://hs.example.com/path").error).toMatch(/https:\/\//);
    expect(validateHeadscaleUrlDraft("HTTPS://HS.EXAMPLE.COM:443/")).toEqual({
      canonical: "https://hs.example.com",
      error: null,
    });
  });

  it("rejects tskey-client- OAuth secrets, >512 chars, and control characters", () => {
    expect(validatePreAuthKeyDraft("tskey-client-abc").error).toMatch(/OAuth client secrets/);
    expect(validatePreAuthKeyDraft("a".repeat(513)).error).toMatch(/invalid characters/);
    expect(validatePreAuthKeyDraft("tskey-auth-foo\nbar").error).toMatch(/invalid characters/);
    expect(validatePreAuthKeyDraft("  tskey-auth-valid-123  ")).toEqual({
      trimmed: "tskey-auth-valid-123",
      error: null,
    });
  });
});

describe("deriveRemoteAccessModel (Tailscale or Headscale state machine)", () => {
  it("hides auth controls when selecting Headscale while saved on Tailscale", () => {
    const status = makeStatus({ enabled: true, state: "online", control_url: "" });
    const model = deriveRemoteAccessModel({
      status,
      remote: remoteStage(status),
      busy: false,
      picked: { forSaved: "tailscale", provider: "headscale" },
      headscaleUrlDraft: "https://hs.example.com",
      authKeyDraft: "",
      pendingConfirmation: null,
    });
    expect(model.savedProvider).toBe("tailscale");
    expect(model.activeProvider).toBe("headscale");
    expect(model.showAuthControls).toBe(false);
    expect(model.showPreAuthKeyForm).toBe(false);
    expect(model.needsSwitchConfirmation).toBe(true);
    expect(model.canSaveHeadscaleServer).toBe(true);
    expect(model.confirmationActive).toBe(false);
  });

  it("requires confirmation across Headscale A -> B, skips canonical-equivalent URLs, and resets on edits", () => {
    const status = makeStatus({
      enabled: true,
      state: "online",
      control_url: "https://hs-a.example.com",
    });

    // Canonical-equivalent URL: not a change, no confirmation, auth not disabled.
    const same = deriveRemoteAccessModel({
      status,
      remote: remoteStage(status),
      busy: false,
      picked: null,
      headscaleUrlDraft: "HTTPS://HS-A.EXAMPLE.COM:443/",
      authKeyDraft: "",
      pendingConfirmation: null,
    });
    expect(same.serverChanged).toBe(false);
    expect(same.hasUnsavedHeadscaleUrl).toBe(false);
    expect(same.needsSwitchConfirmation).toBe(false);

    // Headscale A -> Headscale B: needs confirmation bound to (A, B).
    const changed = deriveRemoteAccessModel({
      status,
      remote: remoteStage(status),
      busy: false,
      picked: null,
      headscaleUrlDraft: "https://hs-b.example.com",
      authKeyDraft: "",
      pendingConfirmation: {
        fromUrl: "https://hs-a.example.com",
        toUrl: "https://hs-b.example.com",
      },
    });
    expect(changed.serverChanged).toBe(true);
    expect(changed.hasUnsavedHeadscaleUrl).toBe(true);
    expect(changed.authDisabled).toBe(true);
    expect(changed.needsSwitchConfirmation).toBe(true);
    expect(changed.confirmationActive).toBe(true);

    // Editing URL to C invalidates confirmation bound to B.
    const edited = deriveRemoteAccessModel({
      status,
      remote: remoteStage(status),
      busy: false,
      picked: null,
      headscaleUrlDraft: "https://hs-c.example.com",
      authKeyDraft: "",
      pendingConfirmation: {
        fromUrl: "https://hs-a.example.com",
        toUrl: "https://hs-b.example.com",
      },
    });
    expect(edited.confirmationActive).toBe(false);
  });

  it("allows safe non-destructive preview of Tailscale while saved on Headscale", () => {
    const status = makeStatus({
      enabled: true,
      state: "needs_approval",
      control_url: "https://hs.example.com",
    });
    const model = deriveRemoteAccessModel({
      status,
      remote: remoteStage(status),
      busy: false,
      picked: { forSaved: "headscale", provider: "tailscale" },
      headscaleUrlDraft: "https://hs.example.com",
      authKeyDraft: "",
      pendingConfirmation: null,
    });
    expect(model.savedProvider).toBe("headscale");
    expect(model.activeProvider).toBe("tailscale");
    expect(model.showAuthControls).toBe(false);
    expect(model.canSwitchToTailscale).toBe(true);
    expect(model.needsSwitchConfirmation).toBe(true);
  });

  it("hides pre-auth key form when Mesh is turned off while enrolled, keeping Sign out available", () => {
    const status = makeStatus(
      { enabled: true, state: "online", control_url: "" },
      { enabled: false, state: "disabled" },
    );
    const model = deriveRemoteAccessModel({
      status,
      remote: remoteStage(status),
      busy: false,
      picked: null,
      headscaleUrlDraft: "",
      authKeyDraft: "",
      pendingConfirmation: null,
    });
    expect(model.meshOffWhileEnrolled).toBe(true);
    expect(model.showPreAuthKeyForm).toBe(false);
    expect(model.canSignOutRemote).toBe(true);
  });

  it("disables Sign in & Connect with key when editing a saved Headscale URL in needs_login", () => {
    const status = makeStatus({
      enabled: true,
      state: "needs_login",
      control_url: "https://hs-a.example.com",
    });
    const model = deriveRemoteAccessModel({
      status,
      remote: remoteStage(status),
      busy: false,
      picked: null,
      headscaleUrlDraft: "https://hs-b.example.com",
      authKeyDraft: "tskey-auth-12345",
      pendingConfirmation: null,
    });
    expect(model.needsSwitchConfirmation).toBe(false);
    expect(model.hasUnsavedHeadscaleUrl).toBe(true);
    expect(model.authDisabled).toBe(true);
    expect(model.canConnectWithKey).toBe(false);
  });

  it("blocks saving or switching control servers when status is null (blocks keyboard Return bypass)", () => {
    const model = deriveRemoteAccessModel({
      status: null,
      remote: remoteStage(null),
      busy: false,
      picked: { forSaved: "tailscale", provider: "headscale" },
      headscaleUrlDraft: "https://hs.example.com",
      authKeyDraft: "",
      pendingConfirmation: null,
    });
    expect(model.canSaveHeadscaleServer).toBe(false);
    expect(model.canSwitchToTailscale).toBe(false);
  });

  it("scopes pre-auth key drafts to the saved control URL so switching servers clears stale keys", () => {
    // Headscale A -> Headscale B clears draft entered on A
    const headscaleADraft = {
      forSavedUrl: "https://hs-a.example.com",
      value: "tskey-auth-server-a",
    };
    expect(scopedServerDraft(headscaleADraft, "https://hs-a.example.com", "")).toBe(
      "tskey-auth-server-a",
    );
    expect(scopedServerDraft(headscaleADraft, "https://hs-b.example.com", "")).toBe("");

    // Tailscale ("") -> Headscale clears draft entered on Tailscale
    const tailscaleDraft = { forSavedUrl: "", value: "tskey-auth-tailscale" };
    expect(scopedServerDraft(tailscaleDraft, "", "")).toBe("tskey-auth-tailscale");
    expect(scopedServerDraft(tailscaleDraft, "https://hs.example.com", "")).toBe("");
  });
});
