import type { EnvironmentId } from "@noli/contracts/baseSchemas";
import { useNavigation, useRoute, type StaticScreenProps } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { use } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { rootStackState } from "../../lib/root-stack-reset";
import { NativeWorkspaceTabActivityContext } from "../../native/v5-workspace-context";
import { useRemoteConnections } from "../../state/use-remote-environment-registry";
import { openPairAgain } from "../connection/openAddMachine";
import { useAdaptiveWorkspaceLayout } from "../layout/adaptive-workspace-context";
import { useMeshFlowLifecycle } from "../mesh/browser-sign-in";
import { postMeshNotice, useMeshCommands, useNodeView } from "../mesh/hooks";
import { MeshMachineDetailContent } from "../mesh/MeshMachineDetailContent";
import { SettingsScreen } from "./components/SettingsScreen";
import { leaveSettingsPage } from "./settings-navigation";

/**
 * Legacy environment-keyed detail screen preserving `settings/environments/:environmentId`
 * deep links and `Settings › Maintenance › Manage environments` pushes.
 */
export function SettingsEnvironmentDetailRouteScreen({
  route,
}: StaticScreenProps<{
  readonly environmentId: EnvironmentId;
}>) {
  return (
    <EnvironmentDetail
      key={route.params.environmentId}
      environmentId={route.params.environmentId}
    />
  );
}

function EnvironmentDetail({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const navigation = useNavigation();
  const route = useRoute();
  const insets = useSafeAreaInsets();
  const { layout } = useAdaptiveWorkspaceLayout();
  const tabActive = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  useMeshFlowLifecycle(tabActive);

  const view = useNodeView();
  const commands = useMeshCommands();
  const connections = useRemoteConnections();
  const environment = connections.connectedEnvironments.find(
    (entry) => entry.environmentId === environmentId,
  );

  const handleForgotten = (message: string, startEpoch: number) => {
    const stack = rootStackState(navigation);
    const currentIndex = stack?.routes.findIndex((candidate) => candidate.key === route.key) ?? -1;
    const belowName = currentIndex > 0 ? stack?.routes[currentIndex - 1]?.name : undefined;
    // Only post the parent-screen notice when returning to Noli Mesh (not Maintenance).
    if (belowName === "SettingsEnvironments" || belowName === "Settings") {
      postMeshNotice(message, startEpoch);
    }
    if (navigation.isFocused()) {
      leaveSettingsPage(navigation, layout.usesSplitView, "SettingsEnvironments");
    }
  };

  return (
    <SettingsScreen title={environment?.environmentLabel ?? gt`Environment`}>
      <ScrollView
        alwaysBounceVertical
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="gap-6 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 18 }}
      >
        <MeshMachineDetailContent
          environmentId={environmentId}
          view={view}
          commands={commands}
          onPairAgain={openPairAgain}
          onForgotten={handleForgotten}
        />
      </ScrollView>
    </SettingsScreen>
  );
}
