import { useGT, useMessages } from "gt-react-native";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { AppState, Linking, PermissionsAndroid, Platform, View } from "react-native";

import { NoliMesh } from "../../../modules/noli-mesh";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import type { AppSymbolName } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { ListRowLayout } from "../../components/ui/ListRowLayout";
import { ListToggleRow } from "../../components/ui/ListToggleRow";
import { Notice } from "../../components/ui/Notice";
import {
  loginMesh,
  setLanEnabledMesh,
  signOutMeshTailscale,
  turnOffMesh,
  turnOnMesh,
} from "../../connection/mesh/machines";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { THIS_DEVICE_SYMBOL } from "../../lib/thisDeviceSymbol";
import { useAtomCommand } from "../../state/use-atom-command";
import { SettingsSection } from "../settings/components/SettingsSection";
import { confirmDiscardState, confirmTailscaleSignOut } from "./confirmations";
import { ControlServerSheet } from "./ControlServerSheet";
import { type MeshCommands, type NodeView, settled } from "./hooks";
import type { MeshAction, Problem } from "./problems";
import { MESH_PRODUCT } from "./product";
import { type PendingBrowserSignIn, resolveBrowserHandoff, stageCopy } from "./stage";

const ANDROID_ACCESS_LOCAL_NETWORK = "android.permission.ACCESS_LOCAL_NETWORK" as Parameters<
  typeof PermissionsAndroid.request
>[0];

interface StageAction {
  readonly action: MeshAction;
  readonly label: string;
  readonly icon: AppSymbolName;
  readonly run: () => void;
}

/** A failed command: what failed, why, and the error's own words. */
export function ProblemNotice(props: {
  readonly problem: Problem | null;
  readonly onDismiss: () => void;
}) {
  if (props.problem === null) return null;
  const { title, detail, raw } = props.problem;
  return (
    <Notice
      tone="danger"
      icon="exclamationmark.triangle"
      message={[`${title}. ${detail}`, raw].filter(Boolean).join("\n")}
      onDismiss={props.onDismiss}
    />
  );
}

/**
 * This phone's node: independent Local network and Remote access transports, coordination server
 * settings, and Turn off Noli Mesh while active.
 */
export function NodeSection(props: {
  readonly view: NodeView;
  readonly commands: MeshCommands;
  /** Shown in First Run when Local network is active without remote access. */
  readonly onFindOnNetwork?: (() => void) | undefined;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const { view, commands, onFindOnNetwork } = props;
  const { stage, status, lan, remote } = view;
  const turnOff = useAtomCommand(turnOffMesh, "mesh turn off");
  const turnOn = useAtomCommand(turnOnMesh, "mesh turn on");
  const setLanEnabled = useAtomCommand(setLanEnabledMesh, "mesh set lan enabled");
  const login = useAtomCommand(loginMesh, "mesh login");
  const signOutTailscale = useAtomCommand(signOutMeshTailscale, "mesh tailscale sign out");

  const [serverSheetOpen, setServerSheetOpen] = useState(false);
  const [browserErrorState, setBrowserErrorState] = useState<{
    readonly controlUrl: string;
    readonly message: string;
  } | null>(null);
  const [localPermissionDenial, setLocalPermissionDenial] = useState<{
    readonly canAskAgain: boolean;
  } | null>(null);
  const signInRequestGen = useRef(0);
  const handledSignInId = useRef<number | null>(null);
  const [pendingBrowserSignIn, setPendingBrowserSignIn] = useState<PendingBrowserSignIn | null>(
    null,
  );

  const effectiveLan =
    localPermissionDenial !== null && (lan.kind === "off" || lan.kind === "permissionDenied")
      ? ({
          kind: "permissionDenied",
          canAskAgain:
            lan.kind === "permissionDenied"
              ? lan.canAskAgain && localPermissionDenial.canAskAgain
              : localPermissionDenial.canAskAgain,
        } as const)
      : lan;

  const controlUrl = status?.tailscale.control_url ?? "";
  const browserOpenError =
    browserErrorState !== null && browserErrorState.controlUrl === controlUrl
      ? browserErrorState.message
      : null;
  const copy = stageCopy(stage, status?.name || null, resolve, controlUrl);
  const authUrl = remote.kind === "signIn" ? remote.authUrl : null;
  const authUrlError = remote.kind === "signIn" ? remote.authUrlError : null;
  const remoteErrorDetail =
    remote.kind === "starting" || remote.kind === "signIn" ? remote.detail : null;
  const browserHandoff = resolveBrowserHandoff(pendingBrowserSignIn, { controlUrl, remote });

  const openSignInUrl = useEffectEvent((url: string) => {
    void tryOpenExternalUrl(url, "provider-auth").then((opened) => {
      if (!opened) {
        setBrowserErrorState({ controlUrl, message: gt`The browser did not open.` });
      }
    });
  });

  const registerBrowserSignIn = (targetControlUrl: string): number => {
    signInRequestGen.current += 1;
    const id = signInRequestGen.current;
    setBrowserErrorState(null);
    setPendingBrowserSignIn({
      id,
      targetControlUrl,
      previousControlUrl: controlUrl,
    });
    return id;
  };

  const cancelBrowserSignIn = (requestId: number) => {
    if (handledSignInId.current !== requestId) {
      handledSignInId.current = requestId;
    }
    setPendingBrowserSignIn((current) => (current?.id === requestId ? null : current));
  };

  // oxlint-disable-next-line noli/no-unreasoned-state-sync -- opens the system browser once per requested sign-in id when a validated link is ready
  useEffect(() => {
    if (pendingBrowserSignIn === null || handledSignInId.current === pendingBrowserSignIn.id) {
      return;
    }
    if (browserHandoff.action === "cancel") {
      handledSignInId.current = pendingBrowserSignIn.id;
    } else if (browserHandoff.action === "open") {
      handledSignInId.current = pendingBrowserSignIn.id;
      openSignInUrl(browserHandoff.url);
    }
  }, [pendingBrowserSignIn, browserHandoff]);

  // oxlint-disable-next-line noli/no-unreasoned-state-sync -- clears Android local-network denial banner automatically when the user grants permission in System Settings and returns
  useEffect(() => {
    if (Platform.OS !== "android" || localPermissionDenial === null) return;
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState !== "active") return;
      void PermissionsAndroid.check(ANDROID_ACCESS_LOCAL_NETWORK)
        .then((granted) => {
          if (granted) setLocalPermissionDenial(null);
        })
        .catch(() => undefined);
    });
    return () => subscription.remove();
  }, [localPermissionDenial]);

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

  const startRemoteSignIn = () => {
    if (authUrl !== null) {
      setBrowserErrorState(null);
      openSignInUrl(authUrl);
      return;
    }
    const reqId = registerBrowserSignIn(controlUrl);
    void commands
      .run("signIn", () => settled(login(undefined)))
      .then((ok) => {
        if (!ok) cancelBrowserSignIn(reqId);
      });
  };

  const restart = () => {
    if (remote.kind === "failed" && effectiveLan.kind === "online") {
      // Non-interactive enable() restarts only tsSlot while preserving saved enrollment and live LAN.
      if (status?.tailscale.enabled) {
        void commands.run("restart", () => settled(turnOn(undefined)));
        return;
      }
      void commands.run("restart", async () => {
        await settled(login(undefined));
        registerBrowserSignIn(controlUrl);
      });
      return;
    }
    // Policy errors (policy_requires_logs) require disconnect + enable to re-check tailnet policy.
    void commands.run("restart", async () => {
      await settled(turnOff(undefined));
      await settled(turnOn(undefined));
    });
  };

  const lanDescription = (() => {
    switch (effectiveLan.kind) {
      case "online":
        return gt`Active on this network`;
      case "starting":
        return gt`Starting`;
      case "suspended":
        return gt`Paused`;
      case "permissionDenied":
        return gt`Permission off`;
      case "failed":
        return effectiveLan.detail ?? gt`Unavailable`;
      case "off":
        return gt`Off`;
    }
  })();

  const remoteDescription = (() => {
    switch (remote.kind) {
      case "online":
        return remote.serverLabel;
      case "starting":
        return gt`Connecting to ${{ server: remote.serverLabel }}`;
      case "signIn":
        return gt`Sign-in needed on ${{ server: remote.serverLabel }}`;
      case "approval":
        return gt`Waiting for approval on ${{ server: remote.serverLabel }}`;
      case "policy":
        return gt`Flow logs required on ${{ server: remote.serverLabel }}`;
      case "suspended":
        return gt`Paused`;
      case "failed":
        return remote.detail ?? gt`Error on ${{ server: remote.serverLabel }}`;
      case "off":
        return gt`Not connected`;
    }
  })();

  const startActions: StageAction[] = [];
  if (stage.kind === "startFailed") {
    if (stage.failure.code === "state_unreadable") {
      startActions.push({
        action: "discard",
        label: gt`Discard and start fresh`,
        icon: "trash",
        run: () =>
          confirmDiscardState(
            () =>
              void commands.run("discard", async () => {
                await NoliMesh.discardProtectedState();
                await view.retryStart();
              }),
          ),
      });
    } else if (stage.failure.code !== "abi_mismatch" && stage.failure.code !== "unsupported") {
      startActions.push({
        action: "start",
        label: gt`Try again`,
        icon: "arrow.clockwise",
        run: () => void commands.run("start", view.retryStart),
      });
    }
  }

  const waiting =
    stage.kind === "starting" ||
    (remote.kind === "starting" && remote.detail === null) ||
    remote.kind === "approval" ||
    (remote.kind === "signIn" &&
      authUrl === null &&
      authUrlError === null &&
      remote.detail === null);
  const hasConfiguredTransport =
    status !== null && (status.lan.enabled || status.tailscale.enabled);
  const canTurnOff = status?.enabled === true && stage.kind !== "startFailed";
  const canTurnOn =
    status !== null && !status.enabled && hasConfiguredTransport && stage.kind !== "startFailed";
  const canSignOutRemote =
    status !== null &&
    (remote.kind === "online" ||
      remote.kind === "approval" ||
      remote.kind === "signIn" ||
      remote.kind === "suspended" ||
      remote.kind === "policy" ||
      (status.tailscale.enabled && remote.kind !== "off"));

  const signInLabel =
    controlUrl === "" ? gt`Sign in to Tailscale` : gt`Sign in to ${{ server: remote.serverLabel }}`;

  const authMismatchMessage =
    authUrlError !== null
      ? gt`Sign-in link did not match ${{ server: remote.serverLabel }}. Check your server's server_url setting and try again.`
      : null;

  const sectionFooter = (() => {
    if (stage.kind === "online") {
      if (effectiveLan.kind === "online" && remote.kind === "online") {
        return gt`Connected on this network and through ${{ server: remote.serverLabel }}.`;
      }
      if (effectiveLan.kind === "online") {
        return gt`Connected on this network.`;
      }
      if (remote.kind === "online") {
        return gt`Connected through ${{ server: remote.serverLabel }}.`;
      }
    }
    return copy.body;
  })();

  return (
    <View className="gap-4">
      <SettingsSection title={gt`This device`} footer={sectionFooter}>
        <ListRowLayout
          icon={THIS_DEVICE_SYMBOL}
          label={copy.title}
          description={status?.name || undefined}
          accessory={waiting ? <AppActivityIndicator /> : undefined}
        />
        {copy.detail ? (
          <View className="px-4 pb-3">
            <Text selectable textRole="caption" className="font-mono text-foreground-muted">
              {copy.detail}
            </Text>
          </View>
        ) : null}

        {stage.kind === "startFailed" ? (
          startActions.map((action) => (
            <ListActionRow
              key={action.action + action.label}
              icon={action.icon}
              label={action.label}
              loading={commands.busy === action.action}
              disabled={commands.busy !== null}
              onPress={action.run}
            />
          ))
        ) : (
          <>
            <ListToggleRow
              icon="wifi"
              label={gt`Local network`}
              description={lanDescription}
              value={status?.lan.enabled === true && status.enabled}
              disabled={commands.busy !== null || status === null}
              onValueChange={toggleLan}
            />

            <ListRowLayout icon="globe" label={gt`Remote access`} description={remoteDescription} />

            {remote.kind === "online" && remote.warning ? (
              <View className="px-4 pb-3">
                <Text selectable textRole="caption" className="font-mono text-foreground-muted">
                  {remote.warning}
                </Text>
              </View>
            ) : null}

            {remote.kind === "off" || (remote.kind === "signIn" && authUrlError === null) ? (
              <ListActionRow
                icon="globe"
                label={signInLabel}
                loading={commands.busy === "signIn"}
                disabled={commands.busy !== null || status === null}
                onPress={startRemoteSignIn}
              />
            ) : null}

            {remote.kind === "signIn" ? (
              <ListActionRow
                icon="arrow.clockwise"
                label={authUrl === null ? gt`Get a sign-in link` : gt`Get a new sign-in link`}
                loading={commands.busy === "newLink"}
                disabled={commands.busy !== null}
                onPress={() => void commands.run("newLink", () => settled(login(undefined)))}
              />
            ) : null}

            {remote.kind === "policy" || remote.kind === "failed" ? (
              <ListActionRow
                icon="arrow.triangle.2.circlepath"
                label={gt`Try again`}
                loading={commands.busy === "restart"}
                disabled={commands.busy !== null}
                onPress={restart}
              />
            ) : null}

            <ListActionRow
              icon="server.rack"
              label={gt`Change control server`}
              disabled={commands.busy !== null || status === null}
              onPress={() => setServerSheetOpen(true)}
            />

            {canSignOutRemote ? (
              <ListActionRow
                icon="arrow.right.circle"
                label={gt`Sign out of ${{ server: remote.serverLabel }}`}
                loading={commands.busy === "tailscaleSignOut"}
                disabled={commands.busy !== null}
                onPress={() =>
                  confirmTailscaleSignOut(remote.serverLabel, () => {
                    void commands.run("tailscaleSignOut", () =>
                      settled(signOutTailscale(undefined)),
                    );
                  })
                }
              />
            ) : null}

            {canTurnOn ? (
              <ListActionRow
                icon="bolt.circle"
                label={gt`Turn on ${{ product: MESH_PRODUCT }}`}
                loading={commands.busy === "turnOn"}
                disabled={commands.busy !== null}
                onPress={() => void commands.run("turnOn", () => settled(turnOn(undefined)))}
              />
            ) : null}

            {canTurnOff ? (
              <ListActionRow
                icon="slash.circle"
                label={gt`Turn off ${{ product: MESH_PRODUCT }}`}
                description={gt`Every machine disconnects until you turn it on again.`}
                loading={commands.busy === "turnOff"}
                disabled={commands.busy !== null}
                onPress={() => void commands.run("turnOff", () => settled(turnOff(undefined)))}
              />
            ) : null}
          </>
        )}
      </SettingsSection>

      {effectiveLan.kind === "permissionDenied" ? (
        <View className="gap-3">
          <Notice
            tone="default"
            message={gt`Local network access is off for Noli. Allow it to find machines on this network, or sign in for remote access.`}
          />
          <Button
            tone="secondary"
            label={effectiveLan.canAskAgain ? gt`Allow local network` : gt`System settings`}
            onPress={() => {
              if (effectiveLan.canAskAgain) {
                toggleLan(true);
              } else {
                void Linking.openSettings();
              }
            }}
          />
        </View>
      ) : null}

      {authMismatchMessage ? <Notice tone="danger" message={authMismatchMessage} /> : null}

      {remoteErrorDetail !== null && authMismatchMessage === null ? (
        <Notice tone="danger" icon="exclamationmark.triangle" message={remoteErrorDetail} />
      ) : null}

      {browserOpenError ? (
        <View className="gap-3">
          <Notice
            tone="danger"
            message={browserOpenError}
            onDismiss={() => setBrowserErrorState(null)}
          />
          {authUrl ? (
            <Button
              tone="secondary"
              label={gt`Open sign-in link`}
              onPress={() => {
                setBrowserErrorState(null);
                openSignInUrl(authUrl);
              }}
            />
          ) : null}
        </View>
      ) : null}

      {onFindOnNetwork !== undefined && effectiveLan.kind === "online" ? (
        <Button
          tone="primary"
          fullWidth
          label={gt`Find machines on this network`}
          disabled={commands.busy !== null}
          onPress={onFindOnNetwork}
        />
      ) : null}

      {serverSheetOpen ? (
        <ControlServerSheet
          status={status}
          commands={commands}
          onClose={() => setServerSheetOpen(false)}
          onBrowserSignInStarted={registerBrowserSignIn}
          onBrowserSignInCancelled={cancelBrowserSignIn}
        />
      ) : null}
    </View>
  );
}
