import { useIsFocused } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { use } from "react";
import { KeyboardAvoidingView, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { NativeWorkspaceTabActivityContext } from "../../native/v5-workspace-context";
import { useMeshFlowLifecycle } from "../mesh/browser-sign-in";
import { useMeshCommands, useNodeView } from "../mesh/hooks";
import { RemoteAccessPanel } from "../mesh/RemoteAccessPanel";
import { SettingsScreen } from "./components/SettingsScreen";

/** Settings › Noli Mesh › Remote access (Tailscale or Headscale configuration). */
export function SettingsMeshRemoteRouteScreen() {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const tabActive = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  const isFocused = useIsFocused();
  useMeshFlowLifecycle(tabActive);
  const view = useNodeView();
  const commands = useMeshCommands();

  return (
    <SettingsScreen title={gt`Remote access`}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1"
      >
        <ScrollView
          alwaysBounceVertical
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          className="flex-1"
          contentContainerClassName="gap-6 px-5 pt-4"
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 18 }}
        >
          <RemoteAccessPanel view={view} commands={commands} active={tabActive && isFocused} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SettingsScreen>
  );
}
