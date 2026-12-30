import { useNavigation } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppBar } from "../../components/ui/AppBar";
import { Notice } from "../../components/ui/Notice";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { useHardwareBack } from "../../lib/backHandler";
import { currentFlowEpoch, useMeshFlowLifecycle } from "../mesh/browser-sign-in";
import {
  useMeshCommands,
  useMeshTopologyData,
  useNodeView,
  useRemotePresenceRefresh,
} from "../mesh/hooks";
import { StateResetSection } from "../mesh/IdentitySections";
import { MeshMachineDetailContent } from "../mesh/MeshMachineDetailContent";
import { MeshNetworkMap } from "../mesh/MeshNetworkMap";
import { PairingFlow } from "../mesh/PairingFlow";
import { MESH_PRODUCT } from "../mesh/product";
import { RemoteAccessPanel } from "../mesh/RemoteAccessPanel";
import { ProblemNotice, RetiredMachinesSection } from "../mesh/RetiredMachinesSection";

type ConnectionsReturnTarget =
  | { readonly kind: "map" }
  | { readonly kind: "machine"; readonly instanceId: string };

type ConnectionsSubView =
  | { readonly kind: "map" }
  | { readonly kind: "remote" }
  | { readonly kind: "machine"; readonly instanceId: string }
  | {
      readonly kind: "pair";
      readonly again?: string;
      readonly returnTo: ConnectionsReturnTarget;
      readonly remoteOpen: boolean;
    };

/**
 * The Noli Mesh quick sheet over the workspace. Uses in-place drill-ins for Remote access,
 * Machine detail, and PairingFlow so no formSheet ever stacks over another formSheet.
 */
export function ConnectionsRouteScreen() {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  useMeshFlowLifecycle(true);

  const view = useNodeView();
  const commands = useMeshCommands();
  const { topology, list, nameOf } = useMeshTopologyData(view.status);
  useRemotePresenceRefresh(view.status, true);

  const [subView, setSubView] = useState<ConnectionsSubView>({ kind: "map" });
  const [sheetNotice, setSheetNotice] = useState<string | null>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const pairRemoteOpen = subView.kind === "pair" && subView.remoteOpen;
  const prevPairRemoteOpen = useRef(pairRemoteOpen);

  // oxlint-disable-next-line noli/no-unreasoned-state-sync -- resets scroll offset when toggling in-place Remote access without remounting PairingFlow
  useEffect(() => {
    if (prevPairRemoteOpen.current === pairRemoteOpen) return;
    prevPairRemoteOpen.current = pairRemoteOpen;
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [pairRemoteOpen]);

  const unwind = () => {
    setSubView((current) => {
      if (current.kind === "pair") {
        if (current.remoteOpen) return { ...current, remoteOpen: false };
        return current.returnTo;
      }
      return { kind: "map" };
    });
  };

  useHardwareBack(subView.kind !== "map", () => {
    unwind();
    return true;
  });

  const openPairInPlace = (returnTo: ConnectionsReturnTarget, again?: string) => {
    setSubView({
      kind: "pair",
      ...(again === undefined ? {} : { again }),
      returnTo,
      remoteOpen: false,
    });
  };

  const title = (() => {
    switch (subView.kind) {
      case "map":
        return MESH_PRODUCT;
      case "remote":
        return gt`Remote access`;
      case "machine":
        return nameOf(subView.instanceId) ?? gt`Machine`;
      case "pair":
        return subView.remoteOpen ? gt`Remote access` : gt`Pair a machine`;
    }
  })();

  const atMap = subView.kind === "map";

  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      <AppBar
        title={title}
        onClose={atMap ? () => navigation.goBack() : undefined}
        closeAccessibilityLabel={gt`Close machines`}
        onBack={atMap ? undefined : unwind}
        guardBack={!atMap}
        actions={
          atMap
            ? [
                {
                  accessibilityLabel: gt`Pair a machine`,
                  icon: "plus",
                  onPress: () => openPairInPlace({ kind: "map" }),
                },
              ]
            : undefined
        }
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1"
      >
        <ScrollView
          key={subView.kind}
          ref={scrollRef}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          className="flex-1"
          contentContainerStyle={{
            paddingBottom: Math.max(insets.bottom, 18) + 18,
            paddingHorizontal: 20,
            paddingTop: 16,
          }}
        >
          {subView.kind === "map" ? (
            <View collapsable={false} className="gap-6">
              <ProblemNotice problem={commands.problem} onDismiss={commands.dismiss} />
              {sheetNotice ? (
                <Notice message={sheetNotice} onDismiss={() => setSheetNotice(null)} />
              ) : null}
              <StateResetSection status={view.status} commands={commands} />
              <MeshNetworkMap
                view={view}
                commands={commands}
                topology={topology}
                mode="full"
                active
                onOpenRemote={() => setSubView({ kind: "remote" })}
                onSelectMachine={(node) =>
                  setSubView({ kind: "machine", instanceId: node.row.instanceId })
                }
                onPairMachine={() => openPairInPlace({ kind: "map" })}
              />
              <RetiredMachinesSection
                retired={list.retired}
                commands={commands}
                onForgotten={(message, startEpoch) => {
                  if (startEpoch === currentFlowEpoch()) setSheetNotice(message);
                }}
              />
            </View>
          ) : null}

          {subView.kind === "remote" ? (
            <RemoteAccessPanel view={view} commands={commands} active />
          ) : null}

          {subView.kind === "machine" ? (
            <MeshMachineDetailContent
              key={subView.instanceId}
              instanceId={subView.instanceId}
              view={view}
              commands={commands}
              inSheet
              onPairAgain={(instanceId) =>
                openPairInPlace({ kind: "machine", instanceId }, instanceId)
              }
              onForgotten={(message, startEpoch) => {
                if (startEpoch === currentFlowEpoch()) setSheetNotice(message);
                const forgottenId = subView.instanceId;
                setSubView((current) =>
                  current.kind === "machine" && current.instanceId === forgottenId
                    ? { kind: "map" }
                    : current,
                );
              }}
            />
          ) : null}

          {subView.kind === "pair" ? (
            <View collapsable={false} className="gap-6">
              <PairingFlow
                scanCodes
                again={subView.again}
                remoteOpen={subView.remoteOpen}
                onRemoteOpenChange={(open) =>
                  setSubView((current) =>
                    current.kind === "pair" ? { ...current, remoteOpen: open } : current,
                  )
                }
                onDone={() =>
                  setSubView((current) =>
                    current.kind === "pair" ? current.returnTo : { kind: "map" },
                  )
                }
              />
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
