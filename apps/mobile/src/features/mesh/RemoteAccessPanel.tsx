import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { NoliMesh } from "../../../modules/noli-mesh";
import { TailscaleMark } from "../../components/brand/TailscaleMark";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text, AppTextInput } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { Notice } from "../../components/ui/Notice";
import { SecretTextInput } from "../../components/ui/SecretTextInput";
import {
  enableMeshWithAuthKey,
  loginMesh,
  setMeshControlServer,
  signOutMeshTailscale,
  turnOffMesh,
  turnOnMesh,
} from "../../connection/mesh/machines";
import { cn } from "../../lib/cn";
import { useAtomCommand } from "../../state/use-atom-command";
import { SettingsSection } from "../settings/components/SettingsSection";
import {
  cancelBrowserSignIn,
  currentFlowEpoch,
  registerBrowserSignIn,
  useMeshBrowserSignIn,
} from "./browser-sign-in";
import { confirmTailscaleSignOut } from "./confirmations";
import { type MeshCommands, type NodeView, settled, useLocalNetworkToggle } from "./hooks";
import {
  deriveRemoteAccessModel,
  scopedServerDraft,
  type PendingSwitchConfirmation,
  type ProviderCardBadge,
  type RemoteProvider,
  type ScopedProviderPick,
  type ScopedServerDraft,
} from "./remote-access-model";
import { ProblemNotice } from "./RetiredMachinesSection";
import { controlServerLabel } from "./stage";

function badgeToneClassName(badge: ProviderCardBadge): string {
  switch (badge.kind) {
    case "connected":
      return "text-success";
    case "signIn":
    case "pending":
    case "paused":
      return "text-warning-foreground";
    case "error":
      return "text-danger-foreground";
    case "starting":
      return "text-foreground-muted";
  }
}

export interface RemoteAccessPanelProps {
  readonly view: NodeView;
  readonly commands: MeshCommands;
  /** Only active consumers claim browser sign-in handoffs. */
  readonly active?: boolean;
}

/**
 * Shared Remote access panel: explicit "Tailscale or Headscale" two-card selector with safe,
 * non-destructive switching, inline enrolled-server confirmation, pre-auth key connection,
 * and non-destructive sign-out.
 */
export function RemoteAccessPanel(props: RemoteAccessPanelProps) {
  const gt = useGT();
  const resolve = useMessages();
  const { view, commands } = props;
  const { status, seq, remote } = view;

  const setControlServer = useAtomCommand(setMeshControlServer, "mesh set control server");
  const enableWithAuthKey = useAtomCommand(enableMeshWithAuthKey, "mesh enable with auth key");
  const login = useAtomCommand(loginMesh, "mesh login");
  const signOutTailscale = useAtomCommand(signOutMeshTailscale, "mesh tailscale sign out");
  const turnOff = useAtomCommand(turnOffMesh, "mesh turn off");
  const turnOn = useAtomCommand(turnOnMesh, "mesh turn on");

  const { effectiveLan } = useLocalNetworkToggle(view, commands);
  const savedControlUrl = status?.tailscale.control_url ?? "";

  const [picked, setPicked] = useState<ScopedProviderPick | null>(null);
  const [urlDraftState, setUrlDraftState] = useState<ScopedServerDraft>(() => ({
    forSavedUrl: savedControlUrl,
    value: savedControlUrl,
  }));
  const headscaleUrlDraft = scopedServerDraft(urlDraftState, savedControlUrl, savedControlUrl);

  const [authKeyDraftState, setAuthKeyDraftState] = useState<ScopedServerDraft>(() => ({
    forSavedUrl: savedControlUrl,
    value: "",
  }));
  const authKeyDraft = scopedServerDraft(authKeyDraftState, savedControlUrl, "");
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingSwitchConfirmation | null>(
    null,
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  const model = deriveRemoteAccessModel({
    status,
    remote,
    busy: commands.busy !== null,
    picked,
    headscaleUrlDraft,
    authKeyDraft,
    pendingConfirmation,
    resolve,
  });

  const { browserOpenError, dismissBrowserOpenError, openSignInUrl } = useMeshBrowserSignIn(
    model.currentControlUrl,
    remote,
    seq,
    { active: props.active ?? true },
  );

  const authUrl = remote.kind === "signIn" ? remote.authUrl : null;
  const authUrlError = remote.kind === "signIn" ? remote.authUrlError : null;
  const remoteErrorDetail =
    remote.kind === "starting" || remote.kind === "signIn" ? remote.detail : null;
  const authMismatchMessage =
    authUrlError !== null
      ? gt`Sign-in link did not match ${{ server: remote.serverLabel }}. Check your server's server_url setting and try again.`
      : null;

  const selectProvider = (provider: RemoteProvider) => {
    if (commands.busy !== null) return;
    setPicked({ forSaved: model.savedProvider, provider });
    setPendingConfirmation(null);
    setValidationError(null);
  };

  const executeServerSwitch = async (targetUrl: string) => {
    setPendingConfirmation(null);
    setValidationError(null);
    const ok = await commands.run("setControlServer", async () => {
      cancelBrowserSignIn();
      await settled(setControlServer(targetUrl));
    });
    if (ok) {
      setPicked(null);
      setUrlDraftState({ forSavedUrl: targetUrl, value: targetUrl });
      setAuthKeyDraftState({ forSavedUrl: targetUrl, value: "" });
    }
  };

  const handleSaveHeadscale = () => {
    if (model.normalizedHeadscaleTarget === null) {
      setValidationError(model.urlError ?? gt`Enter your server URL.`);
      return;
    }
    if (!model.canSaveHeadscaleServer) return;
    if (model.needsSwitchConfirmation && !model.confirmationActive) {
      setPendingConfirmation({
        fromUrl: model.currentControlUrl,
        toUrl: model.normalizedHeadscaleTarget,
      });
      return;
    }
    void executeServerSwitch(model.normalizedHeadscaleTarget);
  };

  const handleUseTailscale = () => {
    if (model.savedProvider !== "headscale" || !model.canSwitchToTailscale) return;
    if (model.needsSwitchConfirmation && !model.confirmationActive) {
      setPendingConfirmation({
        fromUrl: model.currentControlUrl,
        toUrl: "",
      });
      return;
    }
    void executeServerSwitch("");
  };

  const handleSignIn = () => {
    if (model.authDisabled) return;
    if (authUrl !== null) {
      openSignInUrl(authUrl);
      return;
    }
    const epoch = currentFlowEpoch();
    void commands.run("signIn", async () => {
      const reqId = registerBrowserSignIn(model.currentControlUrl, model.currentControlUrl, {
        expectedEpoch: epoch,
      });
      try {
        await settled(login(undefined));
      } catch (error) {
        cancelBrowserSignIn(reqId);
        throw error;
      }
    });
  };

  const handleConnectWithKey = () => {
    if (!model.canConnectWithKey) {
      if (model.keyTrimmed === "") {
        setValidationError(gt`Enter a pre-auth key.`);
      } else if (model.keyError) {
        setValidationError(model.keyError);
      }
      return;
    }
    setValidationError(null);
    const keyToUse = model.keyTrimmed;
    setAuthKeyDraftState({ forSavedUrl: savedControlUrl, value: "" });
    void commands.run("enableWithAuthKey", async () => {
      cancelBrowserSignIn();
      await settled(enableWithAuthKey(keyToUse));
    });
  };

  const handleRestart = () => {
    if (remote.kind === "failed" && effectiveLan.kind === "online") {
      if (status?.tailscale.enabled) {
        void commands.run("restart", () => settled(turnOn(undefined)));
        return;
      }
      const epoch = currentFlowEpoch();
      const beforeSeq = NoliMesh.latest()?.seq ?? null;
      void commands.run("restart", async () => {
        await settled(login(undefined));
        registerBrowserSignIn(model.currentControlUrl, model.currentControlUrl, {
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

  const headscaleSubtitle =
    model.savedProvider === "headscale"
      ? controlServerLabel(model.currentControlUrl)
      : gt`Self-hosted control server`;

  const signInLabel =
    model.currentControlUrl === ""
      ? gt`Sign in to Tailscale`
      : gt`Sign in to ${{ server: remote.serverLabel }}`;

  return (
    <View className="gap-5">
      <ProblemNotice problem={commands.problem} onDismiss={commands.dismiss} />

      {validationError ? (
        <Notice
          tone="danger"
          message={validationError}
          onDismiss={() => setValidationError(null)}
        />
      ) : null}

      {/* Explicit Tailscale or Headscale two-card radio selector */}
      <View className="gap-2">
        <Text className="px-1 font-chrome-medium text-chrome-xs text-foreground-muted">
          {gt`Tailscale or Headscale`}
        </Text>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={gt`Tailscale or Headscale`}
          className="gap-2.5"
        >
          <Pressable
            accessibilityRole="radio"
            accessibilityState={{
              checked: model.activeProvider === "tailscale",
              disabled: commands.busy !== null,
            }}
            disabled={commands.busy !== null}
            onPress={() => selectProvider("tailscale")}
            className={cn(
              "flex-row items-center justify-between gap-3 rounded-xl border px-3.5 py-3 active:opacity-80",
              model.activeProvider === "tailscale"
                ? "border-instrument-lit bg-card"
                : "border-border bg-grouped-card",
            )}
          >
            <View className="min-w-0 flex-1 flex-row items-center gap-3">
              <TailscaleMark size={20} />
              <View className="min-w-0 flex-1 gap-0.5">
                <Text className="text-base font-noli-medium text-foreground">{gt`Tailscale`}</Text>
                <Text className="font-chrome text-chrome-xs text-foreground-muted">
                  tailscale.com
                </Text>
              </View>
            </View>
            {model.savedProvider === "tailscale" && model.cardBadge ? (
              <Text
                className={cn(
                  "font-chrome-medium text-chrome-xs",
                  badgeToneClassName(model.cardBadge),
                )}
              >
                {model.cardBadge.label}
              </Text>
            ) : null}
          </Pressable>

          <Pressable
            accessibilityRole="radio"
            accessibilityState={{
              checked: model.activeProvider === "headscale",
              disabled: commands.busy !== null,
            }}
            disabled={commands.busy !== null}
            onPress={() => selectProvider("headscale")}
            className={cn(
              "flex-row items-center justify-between gap-3 rounded-xl border px-3.5 py-3 active:opacity-80",
              model.activeProvider === "headscale"
                ? "border-instrument-lit bg-card"
                : "border-border bg-grouped-card",
            )}
          >
            <View className="min-w-0 flex-1 flex-row items-center gap-3">
              <SymbolView name="server.rack" size={20} tintColorClassName="accent-foreground" />
              <View className="min-w-0 flex-1 gap-0.5">
                <Text className="text-base font-noli-medium text-foreground">{gt`Headscale`}</Text>
                <Text className="font-chrome text-chrome-xs text-foreground-muted">
                  {headscaleSubtitle}
                </Text>
              </View>
            </View>
            {model.savedProvider === "headscale" && model.cardBadge ? (
              <Text
                className={cn(
                  "font-chrome-medium text-chrome-xs",
                  badgeToneClassName(model.cardBadge),
                )}
              >
                {model.cardBadge.label}
              </Text>
            ) : null}
          </Pressable>
        </View>
      </View>

      {/* Headscale URL editor & save / switch confirmation */}
      {model.activeProvider === "headscale" ? (
        <View className="gap-3">
          <View className="gap-2">
            <Text textRole="footnote" className="text-foreground">
              {gt`Headscale server URL`}
            </Text>
            <AppTextInput
              className="font-mono"
              accessibilityLabel={gt`Headscale server URL`}
              placeholder="https://headscale.example.com"
              value={headscaleUrlDraft}
              onChangeText={(next) => {
                setUrlDraftState({ forSavedUrl: savedControlUrl, value: next });
                setPendingConfirmation(null);
                setValidationError(null);
              }}
              editable={commands.busy === null && status !== null}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              keyboardType="url"
              returnKeyType="done"
              onSubmitEditing={handleSaveHeadscale}
            />
            <Text
              textRole="caption"
              className={model.urlError ? "text-danger-foreground" : "text-foreground-muted"}
            >
              {model.urlError ??
                (model.savedProvider === "tailscale"
                  ? gt`Save your Headscale server URL to sign in or connect with a pre-auth key.`
                  : model.hasUnsavedHeadscaleUrl
                    ? gt`Save the new Headscale server URL before signing in.`
                    : gt`Must use https:// with no path.`)}
            </Text>
          </View>

          {model.confirmationActive ? (
            <View className="gap-3">
              <Notice
                tone="default"
                message={gt`Switching servers signs out of ${{ current: model.currentLabel }}. Paired machines and local network access stay.`}
              />
              <View className="flex-row flex-wrap gap-2">
                <Button
                  tone="primary"
                  label={gt`Switch server`}
                  loading={commands.busy === "setControlServer"}
                  disabled={!model.canSaveHeadscaleServer}
                  onPress={handleSaveHeadscale}
                />
                <Button
                  tone="secondary"
                  label={gt`Cancel`}
                  disabled={commands.busy !== null}
                  onPress={() => setPendingConfirmation(null)}
                />
              </View>
            </View>
          ) : model.savedProvider === "tailscale" || model.serverChanged ? (
            <Button
              tone="primary"
              fullWidth
              label={gt`Save server`}
              loading={commands.busy === "setControlServer"}
              disabled={!model.canSaveHeadscaleServer}
              onPress={handleSaveHeadscale}
            />
          ) : null}
        </View>
      ) : null}

      {/* Safe non-destructive switch from Headscale back to Tailscale */}
      {model.activeProvider === "tailscale" && model.savedProvider === "headscale" ? (
        <View className="gap-3">
          <SettingsSection>
            <View className="gap-1 p-4">
              <Text className="text-base font-noli-medium text-foreground">
                {gt`Switch to Tailscale`}
              </Text>
              <Text className="text-sm text-foreground-muted">
                {gt`Currently using Headscale (${{ host: model.currentLabel }}). Switching disconnects Headscale so you can sign in with Tailscale.`}
              </Text>
            </View>
          </SettingsSection>
          {model.confirmationActive ? (
            <View className="gap-3">
              <Notice
                tone="default"
                message={gt`Switching servers signs out of ${{ current: model.currentLabel }}. Paired machines and local network access stay.`}
              />
              <View className="flex-row flex-wrap gap-2">
                <Button
                  tone="primary"
                  label={gt`Use Tailscale`}
                  loading={commands.busy === "setControlServer"}
                  disabled={!model.canSwitchToTailscale}
                  onPress={handleUseTailscale}
                />
                <Button
                  tone="secondary"
                  label={gt`Cancel`}
                  disabled={commands.busy !== null}
                  onPress={() => setPendingConfirmation(null)}
                />
              </View>
            </View>
          ) : (
            <Button
              tone="primary"
              fullWidth
              label={gt`Use Tailscale`}
              loading={commands.busy === "setControlServer"}
              disabled={!model.canSwitchToTailscale}
              onPress={handleUseTailscale}
            />
          )}
        </View>
      ) : null}

      {/* Auth controls & real state guidance (strictly gated on activeProvider === savedProvider) */}
      {model.showAuthControls ? (
        <View className="gap-4">
          {model.meshOffWhileEnrolled ? (
            <Notice
              tone="default"
              message={gt`Noli Mesh is off. Turn it on to reconnect, or sign out below.`}
            />
          ) : null}

          {remote.kind === "online" && remote.warning ? (
            <Text selectable textRole="caption" className="px-1 font-mono text-foreground-muted">
              {remote.warning}
            </Text>
          ) : null}

          {remote.kind === "approval" ? (
            <Text className="px-1 text-sm text-foreground-muted">
              {model.currentControlUrl !== ""
                ? gt`Approve ${{ phone: status?.name || gt`this device` }} on ${{ server: remote.serverLabel }}. Noli continues by itself.`
                : gt`Your tailnet requires an admin to approve new devices. In the Tailscale admin console, open Machines and approve ${{ phone: status?.name || gt`this device` }}. Noli continues by itself.`}
            </Text>
          ) : null}

          {authMismatchMessage !== null ? (
            <Notice tone="danger" message={authMismatchMessage} />
          ) : null}

          {remoteErrorDetail !== null && authMismatchMessage === null ? (
            <Notice tone="danger" icon="exclamationmark.triangle" message={remoteErrorDetail} />
          ) : null}

          {remote.kind === "signIn" && browserOpenError ? (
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

          {remote.kind === "policy" ? (
            <View className="gap-3">
              <Notice
                tone="danger"
                icon="exclamationmark.triangle"
                message={[
                  gt`The tailnet's policy turns on network flow logging, which Noli Mesh refuses to send. An admin can exclude this device from flow logs, then try again.`,
                  remote.detail,
                ]
                  .filter(Boolean)
                  .join("\n")}
              />
              <Button
                tone="secondary"
                label={gt`Try again`}
                loading={commands.busy === "restart"}
                disabled={model.authDisabled}
                onPress={handleRestart}
              />
            </View>
          ) : null}

          {remote.kind === "failed" ? (
            <View className="gap-3">
              <Notice
                tone="danger"
                icon="exclamationmark.triangle"
                message={
                  remote.detail ??
                  gt`Remote access hit an error on ${{ server: remote.serverLabel }}. Try again.`
                }
              />
              <Button
                tone="secondary"
                label={gt`Try again`}
                loading={commands.busy === "restart"}
                disabled={model.authDisabled}
                onPress={handleRestart}
              />
            </View>
          ) : null}

          {!model.meshOffWhileEnrolled && (remote.kind === "off" || remote.kind === "signIn") ? (
            <View className="flex-row flex-wrap gap-2">
              {remote.kind === "off" || authUrlError === null ? (
                <Button
                  tone="primary"
                  label={signInLabel}
                  loading={commands.busy === "signIn"}
                  disabled={model.authDisabled}
                  onPress={handleSignIn}
                />
              ) : null}
              {remote.kind === "signIn" ? (
                <Button
                  tone="secondary"
                  label={authUrl === null ? gt`Get a sign-in link` : gt`Get a new sign-in link`}
                  loading={commands.busy === "newLink"}
                  disabled={model.authDisabled}
                  onPress={() => void commands.run("newLink", () => settled(login(undefined)))}
                />
              ) : null}
            </View>
          ) : null}

          {model.showPreAuthKeyForm ? (
            <View className="gap-3">
              <View className="gap-2">
                <Text textRole="footnote" className="text-foreground">
                  {gt`Pre-auth key`}
                </Text>
                <SecretTextInput
                  accessibilityLabel={gt`Pre-auth key`}
                  placeholder="tskey-auth-..."
                  value={authKeyDraft}
                  onChangeText={(next) => {
                    setAuthKeyDraftState({ forSavedUrl: savedControlUrl, value: next });
                    setValidationError(null);
                  }}
                  editable={!model.authDisabled}
                  onSubmitEditing={handleConnectWithKey}
                />
                <Text
                  textRole="caption"
                  className={model.keyError ? "text-danger-foreground" : "text-foreground-muted"}
                >
                  {model.keyError ?? gt`Used once and never saved on this device.`}
                </Text>
              </View>
              <Button
                tone="secondary"
                fullWidth
                label={gt`Connect with key`}
                loading={commands.busy === "enableWithAuthKey"}
                disabled={!model.canConnectWithKey}
                onPress={handleConnectWithKey}
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Non-destructive Sign out (available whenever status.tailscale.enabled, even if Mesh is off) */}
      {model.canSignOutRemote ? (
        <SettingsSection>
          <ListActionRow
            icon="arrow.right.circle"
            label={gt`Sign out of ${{ server: remote.serverLabel }}`}
            loading={commands.busy === "tailscaleSignOut"}
            disabled={commands.busy !== null}
            onPress={() =>
              confirmTailscaleSignOut(remote.serverLabel, () => {
                void commands.run("tailscaleSignOut", async () => {
                  cancelBrowserSignIn();
                  await settled(signOutTailscale(undefined));
                });
              })
            }
          />
        </SettingsSection>
      ) : null}
    </View>
  );
}
