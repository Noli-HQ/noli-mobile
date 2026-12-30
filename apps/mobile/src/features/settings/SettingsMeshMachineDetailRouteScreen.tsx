import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { use } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { NativeWorkspaceTabActivityContext } from "../../native/v5-workspace-context";
import { openPairAgain } from "../connection/openAddMachine";
import { useAdaptiveWorkspaceLayout } from "../layout/adaptive-workspace-context";
import { useMeshFlowLifecycle } from "../mesh/browser-sign-in";
import { postMeshNotice, useMeshCommands, useMeshTopologyData, useNodeView } from "../mesh/hooks";
import { MeshMachineDetailContent } from "../mesh/MeshMachineDetailContent";
import { SettingsScreen } from "./components/SettingsScreen";
import { leaveSettingsPage } from "./settings-navigation";

/** Instance-keyed Noli Mesh machine detail pushed from Settings › Noli Mesh. */
export function SettingsMeshMachineDetailRouteScreen({
  route,
}: StaticScreenProps<{
  readonly instanceId: string;
}>) {
  return (
    <MeshMachineDetailScreen key={route.params.instanceId} instanceId={route.params.instanceId} />
  );
}

function MeshMachineDetailScreen({ instanceId }: { readonly instanceId: string }) {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { layout } = useAdaptiveWorkspaceLayout();
  const tabActive = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  useMeshFlowLifecycle(tabActive);

  const view = useNodeView();
  const commands = useMeshCommands();
  const { nameOf } = useMeshTopologyData(view.status);
  const title = nameOf(instanceId) ?? gt`Machine`;

  const handleForgotten = (message: string, startEpoch: number) => {
    postMeshNotice(message, startEpoch);
    if (navigation.isFocused()) {
      leaveSettingsPage(navigation, layout.usesSplitView, "SettingsEnvironments");
    }
  };

  return (
    <SettingsScreen title={title}>
      <ScrollView
        alwaysBounceVertical
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="gap-6 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 18 }}
      >
        <MeshMachineDetailContent
          instanceId={instanceId}
          view={view}
          commands={commands}
          onPairAgain={openPairAgain}
          onForgotten={handleForgotten}
        />
      </ScrollView>
    </SettingsScreen>
  );
}
