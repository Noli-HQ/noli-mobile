import { type StaticScreenProps, useNavigation } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppBar } from "../../components/ui/AppBar";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { useHardwareBack } from "../../lib/backHandler";
import { useMeshFlowLifecycle } from "./browser-sign-in";
import { PairingFlow } from "./PairingFlow";

/**
 * The pairing sheet: the pairing flow in a sheet, as Settings and `openAddMachine` open it. It
 * closes back to where it was opened once the pairing completes. `again` names a machine that
 * refused this phone, which the flow pairs again (`openPairAgain`).
 */
export function MeshPairingRouteScreen({
  route,
}: StaticScreenProps<{ readonly again?: string } | undefined>) {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  useMeshFlowLifecycle(true);
  const [remoteOpen, setRemoteOpen] = useState(false);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const prevRemoteOpen = useRef(remoteOpen);
  const again = route.params?.again;

  // oxlint-disable-next-line noli/no-unreasoned-state-sync -- resets scroll offset when toggling Remote access without remounting PairingFlow
  useEffect(() => {
    if (prevRemoteOpen.current === remoteOpen) return;
    prevRemoteOpen.current = remoteOpen;
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [remoteOpen]);

  const done = () => {
    if (navigation.canGoBack()) navigation.goBack();
  };

  useHardwareBack(remoteOpen, () => {
    setRemoteOpen(false);
    return true;
  });

  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      <AppBar
        title={remoteOpen ? gt`Remote access` : gt`Pair a machine`}
        onClose={remoteOpen ? undefined : () => navigation.goBack()}
        closeAccessibilityLabel={gt`Close pairing`}
        onBack={remoteOpen ? () => setRemoteOpen(false) : undefined}
        guardBack={remoteOpen}
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1"
      >
        <ScrollView
          ref={scrollRef}
          contentInsetAdjustmentBehavior="automatic"
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          className="flex-1"
          contentContainerClassName="gap-6 px-5 pt-4"
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 18 }}
        >
          <PairingFlow
            onDone={done}
            scanCodes
            again={again}
            remoteOpen={remoteOpen}
            onRemoteOpenChange={setRemoteOpen}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
