import { afterEach, describe, expect, it } from "vite-plus/test";

import {
  BROWSER_SIGN_IN_TTL_MS,
  cancelBrowserSignIn,
  claimBrowserHandoff,
  currentFlowEpoch,
  enterMeshFlow,
  getBrowserSignInSnapshot,
  openMeshSignInUrlWithOpener as openMeshSignInUrl,
  registerBrowserSignInIntent as registerBrowserSignIn,
  resetBrowserSignInStoreForTest,
} from "./browser-sign-in-store";
import {
  getMeshCommandsSnapshot,
  getMeshNoticeSnapshot,
  postMeshNotice,
  resetMeshStoresForTest,
  resolveEffectiveLanStage,
  runSharedMeshCommand,
} from "./mesh-flow-stores";
import type { RemoteStage } from "./stage";

const signInReady = (url = "https://login.tailscale.com/a/123"): RemoteStage => ({
  kind: "signIn",
  serverLabel: "Tailscale",
  authUrl: url,
  authUrlError: null,
  detail: null,
});

const failedRemote = (detail = "control error"): RemoteStage => ({
  kind: "failed",
  serverLabel: "Tailscale",
  detail,
});

afterEach(() => {
  resetBrowserSignInStoreForTest();
  resetMeshStoresForTest();
});

describe("browser-sign-in atomic store & flowEpoch lifecycle", () => {
  it("atomically claims a ready URL strictly once across two active consumers", () => {
    const leave1 = enterMeshFlow();
    const leave2 = enterMeshFlow();
    const reqId = registerBrowserSignIn("", "", { registeredSeq: "10", nowMs: 1000 });
    expect(reqId).not.toBeNull();

    // Two simultaneously mounted screens (SettingsEnvironments + SettingsMeshRemote) call claim:
    const first = claimBrowserHandoff({ controlUrl: "", remote: signInReady(), seq: "11" }, 1050);
    const second = claimBrowserHandoff({ controlUrl: "", remote: signInReady(), seq: "11" }, 1050);

    expect(first).toEqual({ action: "open", url: "https://login.tailscale.com/a/123" });
    expect(second).toEqual({ action: "idle" });
    expect(getBrowserSignInSnapshot().pending).toBeNull();
    leave2();
    leave1();
  });

  it("survives popping Back from Remote access while parent Mesh screen remains active", () => {
    const leaveParent = enterMeshFlow();
    const leaveRemote = enterMeshFlow();
    registerBrowserSignIn("", "", { registeredSeq: "1", nowMs: 1000 });
    leaveRemote();
    expect(getBrowserSignInSnapshot().pending).not.toBeNull();

    const claimed = claimBrowserHandoff({ controlUrl: "", remote: signInReady(), seq: "2" }, 2000);
    expect(claimed).toEqual({ action: "open", url: "https://login.tailscale.com/a/123" });
    leaveParent();
  });

  it("cancels pending sign-in, problem, notice, and browserError when active flow count reaches 0", () => {
    const leave = enterMeshFlow();
    registerBrowserSignIn("", "", { registeredSeq: "1", nowMs: 1000 });
    postMeshNotice("studio was forgotten.");
    expect(getMeshNoticeSnapshot()).toBe("studio was forgotten.");

    leave();
    expect(getBrowserSignInSnapshot().activeMeshFlowCount).toBe(0);
    expect(getBrowserSignInSnapshot().pending).toBeNull();
    expect(getBrowserSignInSnapshot().browserError).toBeNull();
    expect(getMeshNoticeSnapshot()).toBeNull();

    // Registration while no Mesh flow is active is dropped.
    expect(registerBrowserSignIn("", "", { registeredSeq: "2", nowMs: 2000 })).toBeNull();
  });

  it("expires stale pending sign-ins past BROWSER_SIGN_IN_TTL_MS", () => {
    const leave = enterMeshFlow();
    registerBrowserSignIn("", "", { registeredSeq: "1", nowMs: 1000 });
    const expired = claimBrowserHandoff(
      { controlUrl: "", remote: signInReady(), seq: "2" },
      1000 + BROWSER_SIGN_IN_TTL_MS + 1,
    );
    expect(expired).toEqual({ action: "cancel" });
    expect(getBrowserSignInSnapshot().pending).toBeNull();
    leave();
  });

  it("fences late command rejection across exit -> re-entry while releasing the inFlight lock", async () => {
    const leave1 = enterMeshFlow();
    let rejectWork!: (err: Error) => void;
    const deferred = new Promise<void>((_, reject) => {
      rejectWork = reject;
    });

    const commandPromise = runSharedMeshCommand("signIn", () => deferred);
    expect(getMeshCommandsSnapshot().busy).toBe("signIn");

    // Exit flow, then re-enter a fresh session before command rejects.
    leave1();
    const leave2 = enterMeshFlow();

    rejectWork(new Error("stale network failure"));
    const ok = await commandPromise;

    expect(ok).toBe(false);
    expect(getMeshCommandsSnapshot().busy).toBeNull();
    // Stale error must NOT repopulate the new session!
    expect(getMeshCommandsSnapshot().problem).toBeNull();

    // Lock is released so a fresh command runs cleanly.
    const nextOk = await runSharedMeshCommand("turnOn", async () => undefined);
    expect(nextOk).toBe(true);
    leave2();
  });

  it("fences late tryOpenExternalUrl failure across exit -> re-entry AND same-flow cancel/register", async () => {
    // 1. Across exit -> re-entry
    const leave1 = enterMeshFlow();
    let resolveOpen1!: (value: boolean) => void;
    const open1 = openMeshSignInUrl(
      "https://login.tailscale.com/a/1",
      "",
      () =>
        new Promise<boolean>((resolve) => {
          resolveOpen1 = resolve;
        }),
    );
    leave1();
    const leave2 = enterMeshFlow();
    resolveOpen1(false);
    await open1;
    expect(getBrowserSignInSnapshot().browserError).toBeNull();

    // 2. Same active flow: unconditional cancel bumps openAttemptGen so late false doesn't repopulate.
    let resolveOpen2!: (value: boolean) => void;
    const open2 = openMeshSignInUrl(
      "https://login.tailscale.com/a/2",
      "",
      () =>
        new Promise<boolean>((resolve) => {
          resolveOpen2 = resolve;
        }),
    );
    cancelBrowserSignIn();
    resolveOpen2(false);
    await open2;
    expect(getBrowserSignInSnapshot().browserError).toBeNull();

    // 3. Same active flow: accepted superseding register bumps openAttemptGen too.
    let resolveOpen3!: (value: boolean) => void;
    const open3 = openMeshSignInUrl(
      "https://login.tailscale.com/a/3",
      "",
      () =>
        new Promise<boolean>((resolve) => {
          resolveOpen3 = resolve;
        }),
    );
    const newerId = registerBrowserSignIn("", "", { registeredSeq: "5", nowMs: 1000 });
    resolveOpen3(false);
    await open3;
    expect(getBrowserSignInSnapshot().browserError).toBeNull();

    // 4. Mismatched scoped cancel leaves the newer request untouched.
    cancelBrowserSignIn((newerId ?? 0) - 1);
    expect(getBrowserSignInSnapshot().pending?.id).toBe(newerId);
    leave2();
  });

  it("handles restart() pre-login beforeSeq capture: waits on stale seq, opens on authUrl, cancels on new terminal seq", () => {
    const leave = enterMeshFlow();
    const epoch = currentFlowEpoch();
    const beforeSeq = "20";

    // Case A: login resolves while stale failed snapshot (seq === beforeSeq) is still showing.
    registerBrowserSignIn("", "", {
      expectedEpoch: epoch,
      registeredSeq: beforeSeq,
      nowMs: 1000,
    });
    expect(
      claimBrowserHandoff({ controlUrl: "", remote: failedRemote(), seq: "20" }, 1100),
    ).toEqual({ action: "wait" });
    expect(getBrowserSignInSnapshot().pending).not.toBeNull();

    // Newer seq delivers authUrl -> opens once!
    expect(claimBrowserHandoff({ controlUrl: "", remote: signInReady(), seq: "21" }, 1200)).toEqual(
      { action: "open", url: "https://login.tailscale.com/a/123" },
    );

    // Case B: genuine new failed snapshot (seq === "22" !== beforeSeq "21") arrives before login settles -> cancels!
    registerBrowserSignIn("", "", {
      expectedEpoch: epoch,
      registeredSeq: "21",
      nowMs: 2000,
    });
    expect(
      claimBrowserHandoff({ controlUrl: "", remote: failedRemote("new error"), seq: "22" }, 2100),
    ).toEqual({ action: "cancel" });
    expect(getBrowserSignInSnapshot().pending).toBeNull();

    // Case C: exit and re-entry before login resolves -> stale epoch registration is dropped!
    leave();
    const leaveAgain = enterMeshFlow();
    expect(
      registerBrowserSignIn("", "", {
        expectedEpoch: epoch,
        registeredSeq: "22",
        nowMs: 3000,
      }),
    ).toBeNull();
    leaveAgain();
  });

  it("preserves stricter combined canAskAgain on Android 17+ local permission denial", () => {
    expect(resolveEffectiveLanStage({ kind: "off" }, { canAskAgain: false })).toEqual({
      kind: "permissionDenied",
      canAskAgain: false,
    });
    expect(
      resolveEffectiveLanStage(
        { kind: "permissionDenied", canAskAgain: true },
        { canAskAgain: false },
      ),
    ).toEqual({ kind: "permissionDenied", canAskAgain: false });
    expect(resolveEffectiveLanStage({ kind: "online" }, { canAskAgain: false })).toEqual({
      kind: "online",
    });
  });

  it("drops a deferred Forget notice across exit -> re-entry using pre-command startEpoch", async () => {
    const leave1 = enterMeshFlow();
    const startEpoch = currentFlowEpoch();
    let resolveForget!: () => void;
    const deferred = new Promise<void>((resolve) => {
      resolveForget = resolve;
    });
    const forgetPromise = runSharedMeshCommand("forget", () => deferred);

    // Leave Mesh and re-enter a new Mesh session before Forget completes.
    leave1();
    const leave2 = enterMeshFlow();
    resolveForget();
    await forgetPromise;

    postMeshNotice("studio was forgotten.", startEpoch);
    expect(getMeshNoticeSnapshot()).toBeNull();

    // A notice from the current session still posts cleanly.
    postMeshNotice("cloud was forgotten.", currentFlowEpoch());
    expect(getMeshNoticeSnapshot()).toBe("cloud was forgotten.");
    leave2();
  });

  it("preserves Tap 1's browser sign-in intent when rapid subsequent taps hit the busy mutex", async () => {
    const leave = enterMeshFlow();
    let resolveLogin!: () => void;
    const deferredLogin = new Promise<void>((resolve) => {
      resolveLogin = resolve;
    });
    const tapSignIn = () => {
      const epoch = currentFlowEpoch();
      return runSharedMeshCommand("signIn", async () => {
        const reqId = registerBrowserSignIn("", "", {
          expectedEpoch: epoch,
          registeredSeq: "10",
          nowMs: 1000,
        });
        try {
          await deferredLogin;
        } catch (error) {
          cancelBrowserSignIn(reqId);
          throw error;
        }
      });
    };

    const firstTap = tapSignIn();
    // Synchronous double-tap before firstTap's microtask runs is rejected immediately.
    expect(await tapSignIn()).toBe(false);
    const firstId = getBrowserSignInSnapshot().pending?.id;
    expect(firstId).toBeDefined();

    // Another tap while login is in flight also returns false without overwriting or canceling Tap 1.
    expect(await tapSignIn()).toBe(false);
    expect(getBrowserSignInSnapshot().pending?.id).toBe(firstId);

    resolveLogin();
    expect(await firstTap).toBe(true);
    expect(claimBrowserHandoff({ controlUrl: "", remote: signInReady(), seq: "11" }, 1100)).toEqual(
      { action: "open", url: "https://login.tailscale.com/a/123" },
    );
    leave();
  });
});
