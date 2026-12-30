import { describe, expect, it } from "vite-plus/test";

import type { NodeStatus } from "../../../modules/noli-mesh";
import {
  controlServerLabel,
  lanStage,
  nodeStage,
  remoteStage,
  resolveBrowserHandoff,
  stageCopy,
  stateResetCopy,
} from "./stage";

const status = (overrides: Partial<NodeStatus>): NodeStatus => ({
  enabled: true,
  state: "starting",
  auth_url: null,
  error: null,
  instance_id: "f".repeat(64),
  name: "phone",
  peers: [],
  servers: [],
  controllers: [],
  pairings: [],
  tailscale: {
    enabled: overrides.enabled ?? true,
    state:
      overrides.state === "suspended_unrecognized" ? "disabled" : (overrides.state ?? "starting"),
    control_url: "",
    auth_url: overrides.auth_url ?? null,
    error: overrides.error ?? null,
  },
  lan: {
    enabled: false,
    state: "disabled",
    error: null,
  },
  ...overrides,
});

const AUTH = "https://login.tailscale.com/a/abc123";

describe("the phone's node stage", () => {
  it("is starting until a status arrives, and a failed start stands over any status", () => {
    expect(nodeStage({ status: null, startFailure: null, network: "unknown" })).toEqual({
      kind: "starting",
    });
    const failure = { code: "key_locked", detail: "keychain locked" };
    expect(
      nodeStage({
        status: status({ state: "online" }),
        startFailure: failure,
        network: "available",
      }),
    ).toEqual({ kind: "startFailed", failure });
  });

  it("maps every Mesh Core state to its own stage", () => {
    const cases: [Partial<NodeStatus>, string][] = [
      [{ enabled: false, state: "disabled" }, "off"],
      [{ state: "starting" }, "starting"],
      [{ state: "needs_login", auth_url: AUTH }, "signIn"],
      [{ state: "needs_approval" }, "approval"],
      [{ state: "policy_requires_logs", error: "flow logs required" }, "policy"],
      [{ state: "error", error: "control unreachable" }, "failed"],
      [{ state: "suspended" }, "suspended"],
      [{ state: "online" }, "online"],
    ];
    const kinds = cases.map(
      ([overrides]) =>
        nodeStage({ status: status(overrides), startFailure: null, network: "available" }).kind,
    );
    expect(kinds).toEqual(cases.map(([, kind]) => kind));
  });

  it("keeps the sign-in link, or waits for one", () => {
    expect(
      nodeStage({
        status: status({ state: "needs_login", auth_url: AUTH }),
        startFailure: null,
        network: "available",
      }),
    ).toEqual({ kind: "signIn", authUrl: AUTH });
    expect(
      nodeStage({
        status: status({ state: "needs_login" }),
        startFailure: null,
        network: "unknown",
      }),
    ).toEqual({ kind: "signIn", authUrl: null });
  });

  it("explains a missing network short of online, but not once online or while off", () => {
    const stageWithoutNetwork = (overrides: Partial<NodeStatus>) =>
      nodeStage({ status: status(overrides), startFailure: null, network: "unavailable" }).kind;
    expect(
      (["starting", "needs_login", "needs_approval", "error"] as const).map((state) =>
        stageWithoutNetwork({ state }),
      ),
    ).toEqual(Array(4).fill("networkUnavailable"));
    expect(stageWithoutNetwork({ state: "online" })).toBe("online");
    expect(stageWithoutNetwork({ enabled: false, state: "disabled" })).toBe("off");
  });

  it("carries Mesh Core's own words: an online warning and a failure's reason", () => {
    const warning = "3 tailnet devices have no IPv4 address";
    const online = nodeStage({
      status: status({ state: "online", error: warning }),
      startFailure: null,
      network: "available",
    });
    expect(online).toEqual({ kind: "online", warning });
    expect(stageCopy(online, "phone").detail).toBe(warning);
    expect(stageCopy({ kind: "failed", detail: "boom" }, null).detail).toBe("boom");
  });

  it("names the phone where the tailnet admin must approve it", () => {
    expect(stageCopy({ kind: "approval" }, "phone").body).toContain("approve phone");
    expect(stageCopy({ kind: "approval" }, null).body).toContain("approve this device");
  });

  it("explains each state reset and what follows", () => {
    expect(stateResetCopy("protected_key_missing")).toMatch(/new identity.*pair them again/);
  });

  it("derives independent lanStage and remoteStage plus Headscale copy", () => {
    expect(controlServerLabel("")).toBe("Tailscale");
    expect(controlServerLabel("https://hs.example.com:8443")).toBe("hs.example.com:8443");

    const lanOnly = status({
      enabled: true,
      state: "online",
      tailscale: {
        enabled: false,
        state: "disabled",
        control_url: "",
        auth_url: null,
        error: null,
      },
      lan: { enabled: true, state: "online", port: 7443, error: null },
    });
    expect(lanStage(lanOnly)).toEqual({ kind: "online" });
    expect(lanStage(lanOnly, "denied", true)).toEqual({
      kind: "permissionDenied",
      canAskAgain: true,
    });
    expect(remoteStage(lanOnly)).toEqual({ kind: "off", serverLabel: "Tailscale" });

    const hsApproval = status({
      enabled: true,
      state: "needs_approval",
      tailscale: {
        enabled: true,
        state: "needs_approval",
        control_url: "https://hs.example.com",
        auth_url: null,
        error: null,
      },
      lan: { enabled: true, state: "online", error: null },
    });
    expect(remoteStage(hsApproval)).toEqual({
      kind: "approval",
      serverLabel: "hs.example.com",
    });
    const approvalCopy = stageCopy(
      { kind: "approval" },
      "iPhone",
      undefined,
      "https://hs.example.com",
    );
    expect(approvalCopy.title).toBe("Waiting for server approval");
    expect(approvalCopy.body).toContain("hs.example.com");
    expect(approvalCopy.body).not.toContain("Tailscale admin console");
  });

  it("surfaces LAN permission denial even when lan.enabled is still false", () => {
    const disabledLan = status({
      enabled: false,
      state: "disabled",
      lan: { enabled: false, state: "disabled", error: null },
    });
    expect(lanStage(disabledLan, "denied", true)).toEqual({
      kind: "permissionDenied",
      canAskAgain: true,
    });
    expect(lanStage(disabledLan, "denied", false)).toEqual({
      kind: "permissionDenied",
      canAskAgain: false,
    });
  });

  it("preserves Go-reported Headscale errors in starting and needs_login states", () => {
    const keyRejected = status({
      enabled: true,
      state: "needs_login",
      tailscale: {
        enabled: true,
        state: "needs_login",
        control_url: "https://hs.example.com",
        auth_url: null,
        error: "Pre-auth key was rejected by control server.",
      },
    });
    expect(remoteStage(keyRejected)).toEqual({
      kind: "signIn",
      serverLabel: "hs.example.com",
      authUrl: null,
      authUrlError: null,
      detail: "Pre-auth key was rejected by control server.",
    });

    const untrustedTls = status({
      enabled: true,
      state: "starting",
      tailscale: {
        enabled: true,
        state: "starting",
        control_url: "https://hs.example.com",
        auth_url: null,
        error: "control server TLS certificate is not trusted by this device",
      },
    });
    expect(remoteStage(untrustedTls)).toEqual({
      kind: "starting",
      serverLabel: "hs.example.com",
      detail: "control server TLS certificate is not trusted by this device",
    });
  });

  it("drives browser sign-in handoff cleanly across already-present URLs, switches, and errors", () => {
    const pendingSwitch = {
      id: 1,
      targetControlUrl: "https://hs.example.com",
      previousControlUrl: "",
    };
    const hsAuth = "https://hs.example.com/register/abc";

    // Still showing the old server while setControlServer is propagating: wait.
    expect(
      resolveBrowserHandoff(pendingSwitch, {
        controlUrl: "",
        remote: {
          kind: "signIn",
          serverLabel: "Tailscale",
          authUrl: AUTH,
          authUrlError: null,
          detail: null,
        },
      }),
    ).toEqual({ action: "wait" });

    // Target server matches and URL is already present: open immediately.
    expect(
      resolveBrowserHandoff(pendingSwitch, {
        controlUrl: "https://hs.example.com",
        remote: {
          kind: "signIn",
          serverLabel: "hs.example.com",
          authUrl: hsAuth,
          authUrlError: null,
          detail: null,
        },
      }),
    ).toEqual({ action: "open", url: hsAuth });

    // Go reports a server_url mismatch / pre-auth error on target server: cancel.
    expect(
      resolveBrowserHandoff(pendingSwitch, {
        controlUrl: "https://hs.example.com",
        remote: {
          kind: "signIn",
          serverLabel: "hs.example.com",
          authUrl: null,
          authUrlError: null,
          detail: "Sign-in URL mismatch",
        },
      }),
    ).toEqual({ action: "cancel" });

    // Switched to a third server: cancel.
    expect(
      resolveBrowserHandoff(pendingSwitch, {
        controlUrl: "https://other.example.com",
        remote: {
          kind: "signIn",
          serverLabel: "other.example.com",
          authUrl: "https://other.example.com/register/xyz",
          authUrlError: null,
          detail: null,
        },
      }),
    ).toEqual({ action: "cancel" });
  });
});
