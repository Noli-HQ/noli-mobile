import { useGT } from "gt-react-native";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import * as Application from "expo-application";
import Constants from "expo-constants";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { MESH_CORE } from "../../../modules/noli-mesh";
import { AppText as Text } from "../../components/ui/AppText";
import { ListRowLayout } from "../../components/ui/ListRowLayout";
import { tryOpenWebLink } from "../../lib/openExternalUrl";
import { MESH_PRODUCT } from "../mesh/product";
import { SettingsRow } from "./components/SettingsRow";
import { PRIVACY_POLICY_URL, SUPPORT_URL } from "./lib/legal-document-url";
import { SettingsSection } from "./components/SettingsSection";
import { SettingsScreen } from "./components/SettingsScreen";

export function SettingsAboutRouteScreen() {
  const gt = useGT();
  const insets = useSafeAreaInsets();

  return (
    <SettingsScreen title={gt`About`}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="gap-6 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 18 }}
      >
        <AppSettingsSection />
      </ScrollView>
    </SettingsScreen>
  );
}

function AppSettingsSection() {
  const gt = useGT();
  const version = Constants.expoConfig?.version ?? "0.0.0";
  // Match app.config.ts's production fallback to avoid mislabeling builds as development.
  const variant = (Constants.expoConfig?.extra?.appVariant as string | undefined) ?? "production";
  const rawPrereleaseVersion = Constants.expoConfig?.extra?.prereleaseVersion;
  const prereleaseVersion =
    typeof rawPrereleaseVersion === "string" && rawPrereleaseVersion.trim().length > 0
      ? rawPrereleaseVersion.trim()
      : null;
  const displayVersion = prereleaseVersion ?? version;
  const variantLabel = prereleaseVersion || variant === "production" ? "" : capitalize(variant);
  // Only the installed binary knows its own build number.
  const build = Application.nativeBuildVersion;
  const versionWithBuild = build ? `${displayVersion} (${build})` : displayVersion;
  const versionLabel = variantLabel ? `${versionWithBuild} · ${variantLabel}` : versionWithBuild;

  return (
    <SettingsSection title={gt({ context: "settings section about this mobile app" })`App`}>
      <SettingsRow icon="internaldrive" label={gt`Client Storage`} target="SettingsClientStorage" />
      <SettingsRow
        icon="doc.on.doc"
        label={gt`Open source licenses`}
        target="SettingsOpenSourceLicenses"
      />
      <SettingsRow
        icon="eye.slash"
        label={gt`Privacy`}
        external
        onPress={() => void tryOpenWebLink(PRIVACY_POLICY_URL)}
      />
      <SettingsRow
        icon="questionmark.bubble"
        label={gt`Support`}
        external
        onPress={() => void tryOpenWebLink(SUPPORT_URL)}
      />
      <ListRowLayout
        icon="info.circle"
        label={gt`Version`}
        accessory={
          <Text selectable textRole="footnote" className="tabular-nums text-foreground-muted">
            {versionLabel}
          </Text>
        }
      />
      <ListRowLayout
        icon="point.3.connected.trianglepath.dotted"
        label={gt`${{ product: MESH_PRODUCT }} Core`}
        accessory={
          <Text selectable textRole="footnote" className="tabular-nums text-foreground-muted">
            {MESH_CORE.version}
          </Text>
        }
      />
    </SettingsSection>
  );
}

function capitalize(value: string): string {
  return value.length > 0 ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}
