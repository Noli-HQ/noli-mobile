import { useIsFocused, useNavigation } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { use } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Notice } from "../../components/ui/Notice";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { useUniwindTheme } from "../../lib/useUniwindTheme";
import { NativeWorkspaceTabActivityContext } from "../../native/v5-workspace-context";
import { openAddMachine } from "../connection/openAddMachine";
import { useMeshFlowLifecycle } from "../mesh/browser-sign-in";
import {
  postMeshNotice,
  useMeshCommands,
  useMeshNotice,
  useMeshTopologyData,
  useNodeView,
  useRemotePresenceRefresh,
} from "../mesh/hooks";
import { IdentitySection, StateResetSection } from "../mesh/IdentitySections";
import { MeshNetworkMap } from "../mesh/MeshNetworkMap";
import { MESH_PRODUCT } from "../mesh/product";
import { ProblemNotice, RetiredMachinesSection } from "../mesh/RetiredMachinesSection";
import { SettingsScreen } from "./components/SettingsScreen";

/**
 * Settings › Connections › Noli Mesh: two-zone spatial network map, paired machines,
 * pairing entry point, and this device's cryptographic identity.
 */
export function SettingsEnvironmentsRouteScreen() {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const headerIconColor = useUniwindTheme()["--color-icon"];
  const tabActive = use(NativeWorkspaceTabActivityContext)?.active ?? true;
  const isFocused = useIsFocused();

  useMeshFlowLifecycle(tabActive);
  const view = useNodeView();
  const commands = useMeshCommands();
  const { notice, dismiss: dismissNotice } = useMeshNotice();
  const { topology, list } = useMeshTopologyData(view.status);
  useRemotePresenceRefresh(view.status, tabActive);

  return (
    <SettingsScreen
      title={MESH_PRODUCT}
      actions={[
        {
          accessibilityLabel: gt`Pair a machine`,
          icon: "plus",
          tintColor: headerIconColor,
          onPress: openAddMachine,
        },
      ]}
    >
      <ScrollView
        alwaysBounceVertical
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="gap-6 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 18 }}
      >
        <ProblemNotice problem={commands.problem} onDismiss={commands.dismiss} />
        {notice ? <Notice message={notice} onDismiss={dismissNotice} /> : null}
        <StateResetSection status={view.status} commands={commands} />
        <MeshNetworkMap
          view={view}
          commands={commands}
          topology={topology}
          mode="full"
          active={tabActive && isFocused}
          onOpenRemote={() => navigation.navigate("SettingsMeshRemote")}
          onSelectMachine={(node) =>
            navigation.navigate("SettingsMeshMachineDetail", { instanceId: node.row.instanceId })
          }
          onPairMachine={openAddMachine}
        />
        <RetiredMachinesSection
          retired={list.retired}
          commands={commands}
          onForgotten={(message, startEpoch) => postMeshNotice(message, startEpoch)}
        />
        <IdentitySection status={view.status} commands={commands} />
      </ScrollView>
    </SettingsScreen>
  );
}
