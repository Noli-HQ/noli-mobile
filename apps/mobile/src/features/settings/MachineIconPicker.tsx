import { machineIconLabel, machineLookLabel } from "@noli/client-runtime/machine-icon-labels";
import { LegendList } from "@legendapp/list/react-native";
import {
  isKnownMachineIcon,
  isMachineBadge,
  type KnownMachineIconId,
  machineBadgeOf,
  type MachineLookInput,
  machineIconOf,
} from "@noli/contracts/machineIcons";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Platform, Pressable, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { MachineIcon } from "../../components/MachineIcon";
import { AppText as Text } from "../../components/ui/AppText";
import { ListChoiceRow } from "../../components/ui/ListChoiceRow";
import { ListSection } from "../../components/ui/ListSection";
import { Notice } from "../../components/ui/Notice";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import { useSearchToolbarInset } from "../../components/ui/useBarInset";
import { cn } from "../../lib/cn";
import { type MachineIconOwner, machineIconSections } from "../../lib/machineIcons";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { SettingsScreen } from "./components/SettingsScreen";

/** The chosen icon and badge; null follows what is detected, and "none" shows no badge. */
export interface MachineLookSetting {
  readonly icon: string | null;
  readonly badge: string | null;
}

type PickerRow =
  | { readonly key: string; readonly title: string }
  | { readonly key: string; readonly icons: ReadonlyArray<KnownMachineIconId> };

const TILE_MIN_WIDTH = 84;

/** Picks the icon and the badge of a machine, or of this device. Each choice applies at once. */
export function MachineIconPicker(props: {
  readonly owner: MachineIconOwner;
  readonly setting: MachineLookSetting;
  readonly detected: Pick<MachineLookInput, "detected" | "detectedKind">;
  /** Why nothing can be picked now, or null. */
  readonly locked: string | null;
  /** Nothing can be picked yet, for no reason worth a line. */
  readonly disabled?: boolean;
  readonly error: string | null;
  readonly onDismissError: () => void;
  readonly onChange: (slot: keyof MachineLookSetting, value: string | null) => void;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const insets = useSafeAreaInsets();
  const [slot, setSlot] = useState<"icon" | "badge">("icon");
  const [query, setQuery] = useState("");
  const [width, setWidth] = useState(0);
  const { fontScale } = useWindowDimensions();
  const { detected, locked, setting } = props;
  const search = {
    value: query,
    onChangeText: setQuery,
    placeholder: slot === "icon" ? gt`Search icons` : gt`Search systems`,
    accessibilityLabel: slot === "icon" ? gt`Search icons` : gt`Search systems`,
    clearAccessibilityLabel: gt`Clear search`,
  };
  const searchInset = useSearchToolbarInset(search);

  const look = {
    icon: machineIconOf({ ...detected, icon: setting.icon }),
    badge: machineBadgeOf({ ...detected, ...setting }),
  };
  const automaticIcon = machineIconOf(detected);
  const automaticBadge = machineBadgeOf({ ...detected, icon: setting.icon });
  // A stored id this build does not know follows what is detected, so Automatic is what it shows.
  const value = setting[slot];
  const known =
    slot === "icon" ? isKnownMachineIcon(value) : value === "none" || isMachineBadge(value);
  const chosen = known ? value : null;
  const choose = (value: string | null) => props.onChange(slot, value);
  const disabled = locked !== null || props.disabled === true;

  const columns = Math.max(2, Math.floor(width / (TILE_MIN_WIDTH * fontScale)));
  const rows: ReadonlyArray<PickerRow> =
    width === 0
      ? []
      : machineIconSections({ slot, owner: props.owner, query, resolve }).flatMap((section) => [
          { key: section.group, title: section.title },
          ...Array.from({ length: Math.ceil(section.icons.length / columns) }, (_, row) => ({
            key: `${section.group}:${row}`,
            icons: section.icons.slice(row * columns, (row + 1) * columns),
          })),
        ]);

  const header = (
    <View className="gap-4 pb-2">
      <View className="items-center gap-2 py-2">
        {/* The name below is read; iOS cannot focus the drawing. */}
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <MachineIcon {...look} size={72} tintColorClassName="accent-foreground" />
        </View>
        <Text className="text-center text-base font-noli-medium text-foreground">
          {machineLookLabel(look, resolve)}
        </Text>
      </View>
      {props.error ? (
        <Notice
          tone="danger"
          icon="exclamationmark.triangle"
          message={props.error}
          onDismiss={props.onDismissError}
        />
      ) : null}
      {locked ? <Text className="px-2 text-sm text-foreground-muted">{locked}</Text> : null}
      <SegmentedControl
        options={[
          { value: "icon", label: gt`Icon` },
          { value: "badge", label: gt({ context: "small system mark on an icon" })`Badge` },
        ]}
        selected={slot}
        onSelect={setSlot}
      />
      {query.trim() === "" ? (
        <ListSection>
          <ListChoiceRow
            label={gt`Automatic`}
            description={
              slot === "icon"
                ? gt`Detected: ${{ name: machineIconLabel(automaticIcon, resolve) }}`
                : automaticBadge === null
                  ? gt`No badge for this icon`
                  : gt`Detected: ${{ name: machineIconLabel(automaticBadge, resolve) }}`
            }
            selected={chosen === null}
            disabled={disabled}
            onPress={() => choose(null)}
          />
          {slot === "badge" ? (
            <ListChoiceRow
              label={gt({ context: "no badge" })`None`}
              selected={chosen === "none"}
              separated
              disabled={disabled}
              onPress={() => choose("none")}
            />
          ) : null}
        </ListSection>
      ) : null}
    </View>
  );

  return (
    <SettingsScreen title={gt`Icon`} search={search}>
      <View
        className="flex-1"
        onLayout={(event) => setWidth(Math.max(0, event.nativeEvent.layout.width - 40))}
      >
        <LegendList
          renderScrollComponent={NativeScrollView}
          className="flex-1"
          contentContainerStyle={{
            paddingHorizontal: 20,
            paddingTop: 12,
            paddingBottom:
              searchInset + (Platform.OS === "ios" ? 18 : Math.max(insets.bottom, 18) + 18),
          }}
          contentInsetAdjustmentBehavior="automatic"
          data={rows}
          estimatedItemSize={88}
          extraData={[chosen, disabled, columns]}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          keyExtractor={(row) => row.key}
          ListHeaderComponent={header}
          ListEmptyComponent={
            width === 0 ? null : (
              <Text className="py-12 text-center text-base text-foreground-muted">
                {slot === "icon"
                  ? gt`No icons match that search.`
                  : gt`No systems match that search.`}
              </Text>
            )
          }
          renderItem={({ item }) =>
            "title" in item ? (
              <Text
                accessibilityRole="header"
                className="px-2 pt-5 pb-1 font-chrome-medium text-chrome text-foreground-muted"
              >
                {item.title}
              </Text>
            ) : (
              <View className="flex-row">
                {item.icons.map((id) => (
                  <IconTile
                    key={id}
                    id={id}
                    width={width / columns}
                    selected={chosen === id}
                    disabled={disabled}
                    onPress={() => choose(id)}
                  />
                ))}
              </View>
            )
          }
          showsVerticalScrollIndicator={false}
        />
      </View>
    </SettingsScreen>
  );
}

function IconTile(props: {
  readonly id: KnownMachineIconId;
  readonly width: number;
  readonly selected: boolean;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) {
  const label = machineIconLabel(props.id, useMessages());
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: props.selected, disabled: props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      style={{ width: props.width }}
      className={cn(
        "min-h-20 items-center gap-1.5 rounded-xl border px-1 py-2.5 active:bg-subtle",
        props.selected ? "border-primary bg-subtle" : "border-transparent",
        props.disabled && "opacity-45",
      )}
    >
      <MachineIcon icon={props.id} size={28} tintColorClassName="accent-icon" />
      <Text className="text-center text-xs text-foreground-muted">{label}</Text>
    </Pressable>
  );
}
