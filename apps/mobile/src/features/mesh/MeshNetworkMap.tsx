import { useAtomValue } from "@effect/atom-react";
import { useGT, useMessages } from "gt-react-native";
import { Pressable, View } from "react-native";
import Svg, { Line } from "react-native-svg";

import { NoliMesh } from "../../../modules/noli-mesh";
import { MachineIcon } from "../../components/MachineIcon";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import type { AppSymbolName } from "../../components/ui/AppSymbol";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { Notice } from "../../components/ui/Notice";
import { ThemedSwitch } from "../../components/ui/ThemedSwitch";
import { loginMesh, turnOffMesh, turnOnMesh } from "../../connection/mesh/machines";
import { cn } from "../../lib/cn";
import { machineLookLabel } from "@noli/client-runtime/machine-icon-labels";
import { deviceLookAtom, detectedDeviceLook } from "../../state/device-look";
import { useAtomCommand } from "../../state/use-atom-command";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { SettingsSection } from "../settings/components/SettingsSection";
import {
  cancelBrowserSignIn,
  currentFlowEpoch,
  registerBrowserSignIn,
  useMeshBrowserSignIn,
} from "./browser-sign-in";
import { confirmDiscardState } from "./confirmations";
import { type MeshCommands, type NodeView, settled, useLocalNetworkToggle } from "./hooks";
import type { MobileMachineNode, MobileSpatialTopology } from "./mesh-map";
import type { MeshAction } from "./problems";
import { MESH_PRODUCT } from "./product";
import { stageCopy } from "./stage";

interface StartAction {
  readonly action: MeshAction;
  readonly label: string;
  readonly icon: AppSymbolName;
  readonly run: () => void;
}

export interface MeshNetworkMapProps {
  readonly view: NodeView;
  readonly commands: MeshCommands;
  readonly topology?: MobileSpatialTopology;
  readonly mode: "full" | "setup";
  /** Only active consumers claim browser sign-in handoffs. */
  readonly active?: boolean;
  readonly onOpenRemote: () => void;
  readonly onSelectMachine?: (node: MobileMachineNode) => void;
  readonly onPairMachine?: () => void;
  /** Shown in First Run when Local network is active without remote access. */
  readonly onFindOnNetwork?: (() => void) | undefined;
}

function MachineChipRow(props: {
  readonly node: MobileMachineNode;
  readonly variant: "active" | "attention" | "offline";
  readonly onPress?: () => void;
}) {
  const resolve = useMessages();
  const { node, variant, onPress } = props;
  const labelParts = [
    node.row.name,
    machineLookLabel(node.look, resolve),
    node.connectionLabel,
    ...(node.transportCopy ? [node.transportCopy] : []),
  ];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={labelParts.join(", ")}
      accessibilityHint={node.detail ?? undefined}
      onPress={onPress}
      className={cn(
        "flex-row items-center justify-between gap-3 rounded-xl border px-3 py-2.5 active:opacity-75",
        variant === "active" && "border-border bg-card",
        variant === "attention" && "border-warning-border bg-card",
        variant === "offline" && "border-dashed border-border bg-transparent opacity-85",
      )}
    >
      <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
        <MachineIcon {...node.look} size={24} tintColorClassName="accent-foreground-muted" />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-sm font-noli-medium text-foreground">{node.row.name}</Text>
          <Text
            className={cn(
              "text-xs",
              variant === "attention" ? "text-warning-foreground" : "text-foreground-muted",
            )}
          >
            {node.connectionLabel}
          </Text>
        </View>
      </View>
      <View className="flex-row items-center gap-2">
        {node.dualPath ? (
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <SymbolView name="globe" size={13} tintColorClassName="accent-info" />
          </View>
        ) : null}
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <SymbolView name="chevron.right" size={12} tintColorClassName="accent-icon-muted" />
        </View>
      </View>
    </Pressable>
  );
}

/**
 * Two-zone spatial network map (`Local network` <-> `Internet` <-> `Tailscale / <headscale-host>`)
 * acting as the single unified machine roster on phones.
 */
export function MeshNetworkMap(props: MeshNetworkMapProps) {
  const gt = useGT();
  const resolve = useMessages();
  const { themeVariables } = useAppearancePreferences();
  const { view, commands, topology, mode, onOpenRemote, onSelectMachine, onPairMachine } = props;
  const { stage, status, seq, remote } = view;
  const setup = mode === "setup";
  const deviceLook = useAtomValue(deviceLookAtom) ?? detectedDeviceLook;

  const turnOff = useAtomCommand(turnOffMesh, "mesh turn off");
  const turnOn = useAtomCommand(turnOnMesh, "mesh turn on");
  const login = useAtomCommand(loginMesh, "mesh login");

  const { effectiveLan, toggleLan, openLocalNetworkSettings } = useLocalNetworkToggle(
    view,
    commands,
  );
  const controlUrl = status?.tailscale.control_url ?? "";
  const { browserOpenError, dismissBrowserOpenError, openSignInUrl } = useMeshBrowserSignIn(
    controlUrl,
    remote,
    seq,
    { active: props.active ?? true },
  );

  const authUrl = remote.kind === "signIn" ? remote.authUrl : null;
  const authUrlError = remote.kind === "signIn" ? remote.authUrlError : null;
  const remoteErrorDetail =
    remote.kind === "starting" || remote.kind === "signIn" ? remote.detail : null;

  const hasConfiguredTransport =
    status !== null && (status.lan.enabled || status.tailscale.enabled);
  const canTurnOff = status?.enabled === true && stage.kind !== "startFailed";
  const canTurnOn =
    status !== null && !status.enabled && hasConfiguredTransport && stage.kind !== "startFailed";

  const signInLabel =
    controlUrl === "" ? gt`Sign in to Tailscale` : gt`Sign in to ${{ server: remote.serverLabel }}`;

  const authMismatchMessage =
    authUrlError !== null
      ? gt`Sign-in link did not match ${{ server: remote.serverLabel }}. Check your server's server_url setting and try again.`
      : null;

  const startRemoteSignIn = () => {
    if (authUrl !== null) {
      openSignInUrl(authUrl);
      return;
    }
    const epoch = currentFlowEpoch();
    void commands.run("signIn", async () => {
      const reqId = registerBrowserSignIn(controlUrl, controlUrl, { expectedEpoch: epoch });
      try {
        await settled(login(undefined));
      } catch (error) {
        cancelBrowserSignIn(reqId);
        throw error;
      }
    });
  };

  const restart = () => {
    if (remote.kind === "failed" && effectiveLan.kind === "online") {
      if (status?.tailscale.enabled) {
        void commands.run("restart", () => settled(turnOn(undefined)));
        return;
      }
      const epoch = currentFlowEpoch();
      const beforeSeq = NoliMesh.latest()?.seq ?? null;
      void commands.run("restart", async () => {
        await settled(login(undefined));
        registerBrowserSignIn(controlUrl, controlUrl, {
          expectedEpoch: epoch,
          registeredSeq: beforeSeq,
        });
      });
      return;
    }
    void commands.run("restart", async () => {
      cancelBrowserSignIn();
      await settled(turnOff(undefined));
      await settled(turnOn(undefined));
    });
  };

  const handleTurnOff = () => {
    void commands.run("turnOff", async () => {
      cancelBrowserSignIn();
      await settled(turnOff(undefined));
    });
  };

  const handleTurnOn = () => {
    void commands.run("turnOn", () => settled(turnOn(undefined)));
  };

  const startActions: StartAction[] = [];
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
                cancelBrowserSignIn();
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

  const lanStateLabel = (() => {
    switch (effectiveLan.kind) {
      case "online":
        return gt`Active`;
      case "starting":
        return gt`Starting`;
      case "suspended":
        return gt`Paused`;
      case "permissionDenied":
        return gt`Permission off`;
      case "failed":
        return gt`Unavailable`;
      case "off":
        return gt`Off`;
    }
  })();

  const lanPeers = topology?.lanPeers ?? [];
  const remotePeers = topology?.remotePeers ?? [];
  const liveUnknownPeers = topology?.liveUnknownPeers ?? [];
  // Under `startFailed`, the spatial zones are replaced by recovery UI; keep any previously
  // live-classified stored machines visible below alongside `liveUnknownPeers`.
  const fallbackLivePeers =
    stage.kind === "startFailed"
      ? [...lanPeers, ...remotePeers, ...liveUnknownPeers]
      : liveUnknownPeers;
  const attentionPeers = topology?.attentionPeers ?? [];
  const offlinePeers = topology?.offlinePeers ?? [];
  const totalMachines = topology?.all.length ?? 0;

  const copy = stageCopy(stage, status?.name || null, resolve, controlUrl);
  const neitherZoneSuspended = effectiveLan.kind !== "suspended" && remote.kind !== "suspended";
  const neitherZoneFailed = effectiveLan.kind !== "failed" && remote.kind !== "failed";
  const showNodeWarning =
    stage.kind === "online" &&
    stage.warning !== null &&
    (remote.kind !== "online" || remote.warning !== stage.warning);

  const remoteBusySpinner =
    (remote.kind === "starting" && remote.detail === null) ||
    remote.kind === "approval" ||
    (remote.kind === "signIn" &&
      authUrl === null &&
      authUrlError === null &&
      remote.detail === null);

  return (
    <View className={setup ? "gap-3" : "gap-4"}>
      {/* Global top banners: Mesh off (Turn on above fold), No network, fallback node failure */}
      {canTurnOn ? (
        <View className="gap-2.5 rounded-xl border border-border bg-grouped-card p-3.5">
          <Text className="text-sm font-noli-medium text-foreground">
            {gt`${{ product: MESH_PRODUCT }} is off`}
          </Text>
          <Button
            tone="primary"
            fullWidth
            label={gt`Turn on ${{ product: MESH_PRODUCT }}`}
            loading={commands.busy === "turnOn"}
            disabled={commands.busy !== null}
            onPress={handleTurnOn}
          />
        </View>
      ) : null}

      {stage.kind === "networkUnavailable" ? (
        <Notice tone="default" icon="wifi.slash" message={`${copy.title}. ${copy.body}`} />
      ) : null}

      {stage.kind === "failed" && neitherZoneFailed ? (
        <View className="gap-2">
          <Notice
            tone="danger"
            icon="exclamationmark.triangle"
            message={[copy.body, stage.detail].filter(Boolean).join("\n")}
          />
          <Button
            tone="secondary"
            size="compact"
            label={gt`Try again`}
            loading={commands.busy === "restart"}
            disabled={commands.busy !== null}
            onPress={restart}
          />
        </View>
      ) : null}

      {/* Start failure replaces ONLY the two spatial zones and bridge; stored machines stay below. */}
      {stage.kind === "startFailed" ? (
        <SettingsSection title={copy.title} footer={copy.body}>
          {copy.detail ? (
            <View className="px-4 py-3">
              <Text selectable textRole="caption" className="font-mono text-foreground-muted">
                {copy.detail}
              </Text>
            </View>
          ) : null}
          {startActions.map((action) => (
            <ListActionRow
              key={action.action + action.label}
              icon={action.icon}
              label={action.label}
              loading={commands.busy === action.action}
              disabled={commands.busy !== null}
              onPress={action.run}
            />
          ))}
        </SettingsSection>
      ) : (
        <View className="gap-0">
          {/* Zone 1: Local network */}
          <View
            className={cn(
              "overflow-hidden rounded-xl border",
              effectiveLan.kind === "online" && "border-success bg-card",
              effectiveLan.kind === "starting" && "border-border bg-card",
              (effectiveLan.kind === "suspended" || effectiveLan.kind === "permissionDenied") &&
                "border-warning-border bg-card",
              effectiveLan.kind === "failed" && "border-danger-border bg-card",
              effectiveLan.kind === "off" && "border-dashed border-border bg-transparent",
            )}
          >
            <View
              className={cn(
                "flex-row items-center justify-between gap-2 border-b border-border-subtle px-3",
                setup ? "py-2" : "py-2.5",
              )}
            >
              <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-2">
                <SymbolView
                  name="wifi"
                  size={15}
                  tintColorClassName={
                    effectiveLan.kind === "online"
                      ? "accent-success"
                      : effectiveLan.kind === "failed"
                        ? "accent-danger-foreground"
                        : effectiveLan.kind === "permissionDenied" ||
                            effectiveLan.kind === "suspended"
                          ? "accent-warning-foreground"
                          : "accent-icon-muted"
                  }
                />
                <Text className="font-chrome-medium text-chrome-sm text-foreground">
                  {gt`Local network`}
                </Text>
                <Text
                  className={cn(
                    "font-chrome text-chrome-xs",
                    effectiveLan.kind === "online" && "text-success",
                    effectiveLan.kind === "failed" && "text-danger-foreground",
                    (effectiveLan.kind === "permissionDenied" ||
                      effectiveLan.kind === "suspended") &&
                      "text-warning-foreground",
                    (effectiveLan.kind === "off" || effectiveLan.kind === "starting") &&
                      "text-foreground-muted",
                  )}
                >
                  {lanStateLabel}
                </Text>
                {effectiveLan.kind === "starting" ? <AppActivityIndicator size="small" /> : null}
              </View>
              <ThemedSwitch
                accessibilityLabel={gt`Local network`}
                value={
                  status?.lan.enabled === true &&
                  status.enabled &&
                  effectiveLan.kind !== "permissionDenied"
                }
                disabled={commands.busy !== null || status === null}
                onValueChange={toggleLan}
              />
            </View>

            <View className={cn("gap-2", setup ? "p-2.5" : "p-3")}>
              {/* This device chip: ALWAYS rendered across all LanStage states; children NOT collapsed with accessible={true}. */}
              <View
                className={cn(
                  "flex-row items-center justify-between gap-2 rounded-xl border border-l-2 border-border bg-grouped-card px-3",
                  effectiveLan.kind === "online" ? "border-l-success" : "border-l-border",
                  setup ? "py-2" : "py-2.5",
                )}
              >
                <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
                  <MachineIcon
                    {...deviceLook}
                    size={24}
                    tintColorClassName="accent-foreground-muted"
                  />
                  <View className="min-w-0 flex-1 gap-0.5">
                    {status?.name ? (
                      <Text className="text-sm font-noli-semibold text-foreground">
                        {status.name}
                      </Text>
                    ) : stage.kind === "starting" ? (
                      <Text className="text-sm font-noli-semibold text-foreground">
                        {gt`Starting ${{ product: MESH_PRODUCT }}`}
                      </Text>
                    ) : null}
                    <Text className="font-chrome text-chrome-xs text-foreground-muted">
                      {gt`This device`}
                    </Text>
                  </View>
                </View>
                {stage.kind === "starting" && status === null ? (
                  <AppActivityIndicator size="small" />
                ) : null}
              </View>

              {!setup
                ? lanPeers.map((node) => (
                    <MachineChipRow
                      key={node.row.instanceId}
                      node={node}
                      variant="active"
                      onPress={onSelectMachine ? () => onSelectMachine(node) : undefined}
                    />
                  ))
                : null}

              {effectiveLan.kind === "permissionDenied" ? (
                <View className="gap-2 pt-1">
                  <Notice
                    tone="default"
                    message={gt`Local network access is off for Noli. Allow it to find machines on this network, or sign in for remote access.`}
                  />
                  <Button
                    tone="secondary"
                    size="compact"
                    label={effectiveLan.canAskAgain ? gt`Allow local network` : gt`System settings`}
                    disabled={effectiveLan.canAskAgain && commands.busy !== null}
                    onPress={() => {
                      if (effectiveLan.canAskAgain) {
                        toggleLan(true);
                      } else {
                        openLocalNetworkSettings();
                      }
                    }}
                  />
                </View>
              ) : null}

              {effectiveLan.kind === "failed" ? (
                <Notice
                  tone="danger"
                  icon="exclamationmark.triangle"
                  message={effectiveLan.detail ?? gt`Local network access hit an error.`}
                />
              ) : null}
            </View>
          </View>

          {/* Dashed vertical Internet bridge via SVG (reliable single-line dashes on Android & iOS) */}
          <View className="flex-row items-center justify-center gap-2 py-1">
            <Svg
              width={2}
              height={setup ? 14 : 18}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <Line
                x1="1"
                y1="0"
                x2="1"
                y2={setup ? "14" : "18"}
                stroke={themeVariables["--color-info"]}
                strokeWidth="1.5"
                strokeDasharray="3 3"
              />
            </Svg>
            <Text className="font-chrome text-chrome-xs text-info">{gt`Internet`}</Text>
          </View>

          {/* Zone 2: Remote access (identical styling for Tailscale and Headscale) */}
          <View
            className={cn(
              "overflow-hidden rounded-xl border border-dashed",
              remote.kind === "online" && "border-info bg-card",
              (remote.kind === "signIn" ||
                remote.kind === "approval" ||
                remote.kind === "suspended") &&
                "border-warning-border bg-card",
              (remote.kind === "policy" || remote.kind === "failed") &&
                "border-danger-border bg-card",
              (remote.kind === "off" || remote.kind === "starting") &&
                "border-border bg-transparent",
            )}
          >
            <View
              className={cn(
                "flex-row items-center justify-between gap-2 border-b border-border-subtle px-3",
                setup ? "py-2" : "py-2.5",
              )}
            >
              <View className="min-w-0 flex-1 flex-row items-center gap-2">
                <SymbolView
                  name="globe"
                  size={15}
                  tintColorClassName={
                    remote.kind === "online"
                      ? "accent-info"
                      : remote.kind === "failed" || remote.kind === "policy"
                        ? "accent-danger-foreground"
                        : remote.kind === "signIn" ||
                            remote.kind === "approval" ||
                            remote.kind === "suspended"
                          ? "accent-warning-foreground"
                          : "accent-icon-muted"
                  }
                />
                <Text
                  className="min-w-0 flex-1 font-chrome-medium text-chrome-sm text-foreground"
                  numberOfLines={2}
                >
                  {remote.serverLabel}
                </Text>
                {remoteBusySpinner ? <AppActivityIndicator size="small" /> : null}
              </View>
              <Button
                tone="secondary"
                size="compact"
                label={gt`Configure`}
                disabled={commands.busy !== null || status === null}
                onPress={onOpenRemote}
              />
            </View>

            <View className={cn("gap-2", setup ? "p-2.5" : "p-3")}>
              {!setup && remote.kind === "online"
                ? remotePeers.map((node) => (
                    <MachineChipRow
                      key={node.row.instanceId}
                      node={node}
                      variant="active"
                      onPress={onSelectMachine ? () => onSelectMachine(node) : undefined}
                    />
                  ))
                : null}

              {remote.kind === "online" && (setup || remotePeers.length === 0) ? (
                <Text className="text-xs text-foreground-muted">
                  {!setup && lanPeers.length > 0
                    ? gt`All active machines reached locally.`
                    : gt`Connected through ${{ server: remote.serverLabel }}.`}
                </Text>
              ) : null}

              {remote.kind === "online" && remote.warning ? (
                <Text selectable textRole="caption" className="font-mono text-foreground-muted">
                  {remote.warning}
                </Text>
              ) : null}

              {remote.kind === "off" ? (
                <>
                  <Text className="text-xs text-foreground-muted">
                    {canTurnOn && status?.tailscale.enabled === true
                      ? gt`Off while ${{ product: MESH_PRODUCT }} is off.`
                      : gt`Not connected.`}
                  </Text>
                  {!canTurnOn ? (
                    <View className="flex-row flex-wrap gap-2">
                      <Button
                        tone={setup && effectiveLan.kind !== "online" ? "primary" : "secondary"}
                        size="compact"
                        label={signInLabel}
                        loading={commands.busy === "signIn"}
                        disabled={commands.busy !== null || status === null}
                        onPress={startRemoteSignIn}
                      />
                    </View>
                  ) : null}
                </>
              ) : null}

              {remote.kind === "starting" ? (
                <>
                  <Text className="text-xs text-foreground-muted">
                    {gt`Connecting to ${{ server: remote.serverLabel }}…`}
                  </Text>
                  {remote.detail !== null ? (
                    <Notice tone="danger" icon="exclamationmark.triangle" message={remote.detail} />
                  ) : null}
                </>
              ) : null}

              {remote.kind === "signIn" ? (
                <>
                  {authMismatchMessage !== null ? (
                    <Notice tone="danger" message={authMismatchMessage} />
                  ) : (
                    <Text className="text-xs text-foreground-muted">
                      {authUrl === null
                        ? gt`Waiting for ${{ server: remote.serverLabel }}'s sign-in link. If it doesn't come, ask for a new one.`
                        : gt`Sign in with ${{ server: remote.serverLabel }} in the browser, then come back. Noli continues by itself.`}
                    </Text>
                  )}
                  {remoteErrorDetail !== null && authMismatchMessage === null ? (
                    <Notice
                      tone="danger"
                      icon="exclamationmark.triangle"
                      message={remoteErrorDetail}
                    />
                  ) : null}
                  {browserOpenError ? (
                    <View className="gap-2">
                      <Notice
                        tone="danger"
                        message={browserOpenError}
                        onDismiss={dismissBrowserOpenError}
                      />
                      {authUrl ? (
                        <Button
                          tone="secondary"
                          size="compact"
                          label={gt`Open sign-in link`}
                          onPress={() => openSignInUrl(authUrl)}
                        />
                      ) : null}
                    </View>
                  ) : null}
                  <View className="flex-row flex-wrap gap-2">
                    {authUrlError === null ? (
                      <Button
                        tone={setup && effectiveLan.kind !== "online" ? "primary" : "secondary"}
                        size="compact"
                        label={signInLabel}
                        loading={commands.busy === "signIn"}
                        disabled={commands.busy !== null || status === null}
                        onPress={startRemoteSignIn}
                      />
                    ) : null}
                    <Button
                      tone="secondary"
                      size="compact"
                      label={authUrl === null ? gt`Get a sign-in link` : gt`Get a new sign-in link`}
                      loading={commands.busy === "newLink"}
                      disabled={commands.busy !== null}
                      onPress={() => void commands.run("newLink", () => settled(login(undefined)))}
                    />
                  </View>
                </>
              ) : null}

              {remote.kind === "approval" ? (
                <Text className="text-xs text-foreground-muted">
                  {controlUrl !== ""
                    ? gt`Approve ${{ phone: status?.name || gt`this device` }} on ${{ server: remote.serverLabel }}. Noli continues by itself.`
                    : gt`Your tailnet requires an admin to approve new devices. In the Tailscale admin console, open Machines and approve ${{ phone: status?.name || gt`this device` }}. Noli continues by itself.`}
                </Text>
              ) : null}

              {remote.kind === "policy" ? (
                <>
                  <Text className="text-xs text-foreground-muted">
                    {gt`The tailnet's policy turns on network flow logging, which Noli Mesh refuses to send. An admin can exclude this device from flow logs, then try again.`}
                  </Text>
                  {remote.detail ? (
                    <Text selectable textRole="caption" className="font-mono text-foreground-muted">
                      {remote.detail}
                    </Text>
                  ) : null}
                  <Button
                    tone="secondary"
                    size="compact"
                    label={gt`Try again`}
                    loading={commands.busy === "restart"}
                    disabled={commands.busy !== null}
                    onPress={restart}
                  />
                </>
              ) : null}

              {remote.kind === "failed" ? (
                <>
                  <Text className="text-xs text-foreground-muted">
                    {gt`Remote access hit an error on ${{ server: remote.serverLabel }}. Try again.`}
                  </Text>
                  {remote.detail ? (
                    <Notice tone="danger" icon="exclamationmark.triangle" message={remote.detail} />
                  ) : null}
                  <Button
                    tone="secondary"
                    size="compact"
                    label={gt`Try again`}
                    loading={commands.busy === "restart"}
                    disabled={commands.busy !== null}
                    onPress={restart}
                  />
                </>
              ) : null}

              {remote.kind === "suspended" ? (
                <Text className="text-xs text-foreground-muted">
                  {gt`Paused while the app is in the background.`}
                </Text>
              ) : null}
            </View>
          </View>
        </View>
      )}

      {stage.kind === "suspended" && neitherZoneSuspended ? (
        <Text className="px-1 text-xs text-foreground-muted">
          {gt`Noli Mesh pauses while the app is in the background and resumes when you come back.`}
        </Text>
      ) : null}

      {showNodeWarning ? (
        <Text selectable textRole="caption" className="px-1 font-mono text-foreground-muted">
          {stage.warning}
        </Text>
      ) : null}

      {/* Stored-machine roster stays visible even under `startFailed` so users keep full visibility */}
      {!setup ? (
        <>
          {fallbackLivePeers.length > 0 ? (
            <View className="gap-2">
              {fallbackLivePeers.map((node) => (
                <MachineChipRow
                  key={node.row.instanceId}
                  node={node}
                  variant="active"
                  onPress={onSelectMachine ? () => onSelectMachine(node) : undefined}
                />
              ))}
            </View>
          ) : null}

          {attentionPeers.length > 0 ? (
            <View className="gap-2">
              <Text className="px-1 font-chrome-medium text-chrome-xs text-foreground-muted">
                {gt`Needs attention`}
              </Text>
              {attentionPeers.map((node) => (
                <MachineChipRow
                  key={node.row.instanceId}
                  node={node}
                  variant="attention"
                  onPress={onSelectMachine ? () => onSelectMachine(node) : undefined}
                />
              ))}
            </View>
          ) : null}

          {offlinePeers.length > 0 ? (
            <View className="gap-2">
              <Text className="px-1 font-chrome-medium text-chrome-xs text-foreground-muted">
                {gt`Offline`}
              </Text>
              {offlinePeers.map((node) => (
                <MachineChipRow
                  key={node.row.instanceId}
                  node={node}
                  variant="offline"
                  onPress={onSelectMachine ? () => onSelectMachine(node) : undefined}
                />
              ))}
            </View>
          ) : null}

          {totalMachines === 0 ? (
            <View className="gap-3">
              <Text className="px-1 text-sm text-foreground-muted">
                {gt`No machines are paired with this device yet.`}
              </Text>
              {onPairMachine ? (
                <Button
                  tone={canTurnOn ? "secondary" : "primary"}
                  fullWidth
                  label={gt`Pair a machine`}
                  onPress={onPairMachine}
                />
              ) : null}
            </View>
          ) : onPairMachine ? (
            <Button tone="secondary" fullWidth label={gt`Pair a machine`} onPress={onPairMachine} />
          ) : null}
        </>
      ) : null}

      {/* First Run LAN-only discovery CTA */}
      {setup && props.onFindOnNetwork !== undefined && effectiveLan.kind === "online" ? (
        <Button
          tone="primary"
          fullWidth
          label={gt`Find machines on this network`}
          disabled={commands.busy !== null}
          onPress={props.onFindOnNetwork}
        />
      ) : null}

      {/* Network power control (Turn off Noli Mesh) right below the map (U32) */}
      {canTurnOff ? (
        <SettingsSection>
          <ListActionRow
            icon="slash.circle"
            label={gt`Turn off ${{ product: MESH_PRODUCT }}`}
            description={
              setup ? undefined : gt`Every machine disconnects until you turn it on again.`
            }
            loading={commands.busy === "turnOff"}
            disabled={commands.busy !== null}
            onPress={handleTurnOff}
          />
        </SettingsSection>
      ) : null}
    </View>
  );
}
