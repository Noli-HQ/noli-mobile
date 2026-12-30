import { useGT } from "gt-react-native";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";

import { normalizeControlUrl, type NodeStatus } from "../../../modules/noli-mesh";
import { AppText as Text, AppTextInput } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ListChoiceRow } from "../../components/ui/ListChoiceRow";
import { Notice } from "../../components/ui/Notice";
import { SecretTextInput } from "../../components/ui/SecretTextInput";
import { Sheet } from "../../components/ui/Sheet";
import {
  enableMeshWithAuthKey,
  loginMesh,
  setMeshControlServer,
} from "../../connection/mesh/machines";
import { useAtomCommand } from "../../state/use-atom-command";
import { SettingsSection } from "../settings/components/SettingsSection";
import { type MeshCommands, settled } from "./hooks";
import { controlServerLabel } from "./stage";

type ServerChoice = "tailscale" | "custom";
type AuthMethod = "browser" | "authKey";

export interface ControlServerSheetProps {
  readonly status: NodeStatus | null;
  readonly commands: MeshCommands;
  readonly onClose: () => void;
  /** Registers browser sign-in intent and returns a request id that can be cancelled on failure. */
  readonly onBrowserSignInStarted: (targetControlUrl: string) => number;
  /** Cancels a pending browser sign-in request when the command fails before handoff. */
  readonly onBrowserSignInCancelled: (requestId: number) => void;
}

/**
 * Configures the coordination server (official Tailscale or self-hosted Headscale) and sign-in
 * method (interactive browser sign-in or one-shot pre-auth key). Uses inline confirmation when
 * switching away from an enrolled server (zero nested dialogs).
 */
export function ControlServerSheet(props: ControlServerSheetProps) {
  const gt = useGT();
  const { status, commands, onClose, onBrowserSignInStarted, onBrowserSignInCancelled } = props;
  const setControlServer = useAtomCommand(setMeshControlServer, "mesh set control server");
  const enableWithAuthKey = useAtomCommand(enableMeshWithAuthKey, "mesh enable with auth key");
  const login = useAtomCommand(loginMesh, "mesh login");

  const currentControlUrl = status?.tailscale.control_url ?? "";
  const currentLabel = controlServerLabel(currentControlUrl);
  const alreadyEnrolled =
    status?.tailscale.state === "online" || status?.tailscale.state === "needs_approval";

  const [choice, setChoice] = useState<ServerChoice>(
    currentControlUrl === "" ? "tailscale" : "custom",
  );
  const [urlText, setUrlText] = useState(currentControlUrl);
  const [method, setMethod] = useState<AuthMethod>("browser");
  const [authKey, setAuthKey] = useState("");
  const [confirmingSwitch, setConfirmingSwitch] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  let normalizedTarget: string | null = "";
  let urlError: string | null = null;
  if (choice === "custom") {
    if (urlText.trim() === "") {
      normalizedTarget = null;
    } else {
      try {
        const canonical = normalizeControlUrl(urlText);
        if (canonical === "") {
          urlError = gt`That URL is official Tailscale. Choose Tailscale above instead.`;
          normalizedTarget = null;
        } else {
          normalizedTarget = canonical;
        }
      } catch {
        urlError = gt`Must use https:// with no path, credentials, or loopback address.`;
        normalizedTarget = null;
      }
    }
  }

  const serverChanged = normalizedTarget !== null && normalizedTarget !== currentControlUrl;
  const showAuthMethod = !(alreadyEnrolled && !serverChanged);
  const needsSwitchConfirm = alreadyEnrolled && serverChanged;

  const keyTrimmed = authKey.trim();
  const keyError =
    showAuthMethod && method === "authKey" && keyTrimmed !== ""
      ? keyTrimmed.startsWith("tskey-client-")
        ? gt`OAuth client secrets (tskey-client-) are not supported. Use a pre-auth key.`
        : keyTrimmed.length > 512 || /[\x00-\x20\x7f]/.test(keyTrimmed)
          ? gt`Pre-auth key contains invalid characters.`
          : null
      : null;

  const canSubmit =
    commands.busy === null &&
    normalizedTarget !== null &&
    urlError === null &&
    keyError === null &&
    (!showAuthMethod || method === "browser" || keyTrimmed !== "");

  const execute = async () => {
    if (normalizedTarget === null) return;
    setValidationError(null);
    setConfirmingSwitch(false);
    const targetUrl = normalizedTarget;
    const keyToUse = method === "authKey" ? keyTrimmed : "";
    setAuthKey("");
    if (serverChanged) {
      const ok = await commands.run("setControlServer", () => settled(setControlServer(targetUrl)));
      if (!ok) return;
    }
    if (!showAuthMethod) {
      onClose();
      return;
    }
    if (method === "authKey") {
      const ok = await commands.run("enableWithAuthKey", () =>
        settled(enableWithAuthKey(keyToUse)),
      );
      if (ok) onClose();
      return;
    }
    if (
      !serverChanged &&
      status?.tailscale.state === "needs_login" &&
      status.tailscale.auth_url !== null
    ) {
      onBrowserSignInStarted(targetUrl);
      onClose();
      return;
    }
    const requestId = onBrowserSignInStarted(targetUrl);
    const ok = await commands.run("signIn", () => settled(login(undefined)));
    if (ok) {
      onClose();
    } else {
      onBrowserSignInCancelled(requestId);
    }
  };

  const handlePrimaryPress = () => {
    if (!canSubmit) {
      if (choice === "custom" && urlText.trim() === "") {
        setValidationError(gt`Enter your server URL.`);
      } else if (showAuthMethod && method === "authKey" && keyTrimmed === "") {
        setValidationError(gt`Enter a pre-auth key.`);
      }
      return;
    }
    if (needsSwitchConfirm && !confirmingSwitch) {
      setConfirmingSwitch(true);
      return;
    }
    void execute();
  };

  return (
    <Sheet title={gt`Control server`} onClose={onClose} dismissDisabled={commands.busy !== null}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1"
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerClassName="gap-6 px-5 pb-8 pt-2"
        >
          {commands.problem ? (
            <Notice
              tone="danger"
              icon="exclamationmark.triangle"
              message={[
                `${commands.problem.title}. ${commands.problem.detail}`,
                commands.problem.raw,
              ]
                .filter(Boolean)
                .join("\n")}
              onDismiss={commands.dismiss}
            />
          ) : null}

          {validationError ? (
            <Notice
              tone="danger"
              message={validationError}
              onDismiss={() => setValidationError(null)}
            />
          ) : null}

          <SettingsSection title={gt`Server`}>
            <ListChoiceRow
              label={gt`Tailscale`}
              selected={choice === "tailscale"}
              disabled={commands.busy !== null}
              onPress={() => {
                setChoice("tailscale");
                setConfirmingSwitch(false);
                setValidationError(null);
              }}
            />
            <ListChoiceRow
              label={gt`Custom server (Headscale)`}
              separated
              selected={choice === "custom"}
              disabled={commands.busy !== null}
              onPress={() => {
                setChoice("custom");
                setConfirmingSwitch(false);
                setValidationError(null);
              }}
            />
          </SettingsSection>

          {choice === "custom" ? (
            <View className="gap-2">
              <Text textRole="footnote" className="text-foreground">
                {gt`Server URL`}
              </Text>
              <AppTextInput
                className="font-mono"
                accessibilityLabel={gt`Server URL`}
                placeholder="https://headscale.example.com"
                value={urlText}
                onChangeText={(next) => {
                  setUrlText(next);
                  setConfirmingSwitch(false);
                  setValidationError(null);
                }}
                editable={commands.busy === null}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="off"
                keyboardType="url"
                returnKeyType="done"
              />
              <Text
                textRole="caption"
                className={urlError ? "text-danger-foreground" : "text-foreground-muted"}
              >
                {urlError ?? gt`Must use https:// with no path.`}
              </Text>
            </View>
          ) : null}

          {showAuthMethod ? (
            <SettingsSection title={gt`Sign-in method`}>
              <ListChoiceRow
                label={gt`Sign in with browser`}
                selected={method === "browser"}
                disabled={commands.busy !== null}
                onPress={() => {
                  setMethod("browser");
                  setValidationError(null);
                }}
              />
              <ListChoiceRow
                label={gt`Use a pre-auth key`}
                separated
                selected={method === "authKey"}
                disabled={commands.busy !== null}
                onPress={() => {
                  setMethod("authKey");
                  setValidationError(null);
                }}
              />
            </SettingsSection>
          ) : null}

          {showAuthMethod && method === "authKey" ? (
            <View className="gap-2">
              <Text textRole="footnote" className="text-foreground">
                {gt`Pre-auth key`}
              </Text>
              <SecretTextInput
                accessibilityLabel={gt`Pre-auth key`}
                placeholder="tskey-auth-..."
                value={authKey}
                onChangeText={(next) => {
                  setAuthKey(next);
                  setValidationError(null);
                }}
                editable={commands.busy === null}
                onSubmitEditing={handlePrimaryPress}
              />
              <Text
                textRole="caption"
                className={keyError ? "text-danger-foreground" : "text-foreground-muted"}
              >
                {keyError ?? gt`Used once and never saved on this device.`}
              </Text>
            </View>
          ) : null}

          {confirmingSwitch ? (
            <View className="gap-3">
              <Notice
                tone="default"
                message={gt`Switching servers signs out of ${{ current: currentLabel }}. Paired machines and local network access stay.`}
              />
              <View className="flex-row flex-wrap gap-3">
                <Button
                  tone="primary"
                  label={gt`Switch and connect`}
                  loading={commands.busy !== null}
                  disabled={!canSubmit}
                  onPress={() => void execute()}
                />
                <Button
                  tone="secondary"
                  label={gt`Cancel`}
                  disabled={commands.busy !== null}
                  onPress={() => setConfirmingSwitch(false)}
                />
              </View>
            </View>
          ) : (
            <Button
              tone="primary"
              fullWidth
              label={showAuthMethod ? gt`Save and connect` : gt`Save`}
              loading={commands.busy !== null}
              disabled={!canSubmit}
              onPress={handlePrimaryPress}
            />
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Sheet>
  );
}
