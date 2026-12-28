import type { ReactNode } from "react";
import { Platform, Pressable, View } from "react-native";

import { cn } from "../../lib/cn";
import { SymbolView, type AppSymbolName } from "./AppSymbol";
import { AppText as Text } from "./AppText";
import { FocusMark, useFocusMark } from "./FocusMark";
import { NavigationRow } from "./NavigationRow";
import { SelectionRule } from "./SelectionRule";

/** A picker row in a grouped list; the first and last rows round the group's corners. */
export function SelectionRow(props: {
  readonly icon?: AppSymbolName;
  /** Drawn where the icon goes, for marks a symbol can't express (a label's color dot). */
  readonly leading?: ReactNode;
  readonly onPress: () => void;
  readonly disabled?: boolean;
  readonly selected: boolean;
  /** "checkbox" when several rows can be selected at once. */
  readonly role?: "radio" | "checkbox";
  readonly isFirst?: boolean;
  readonly isLast?: boolean;
  readonly subtitle?: string;
  readonly title: string;
}) {
  const role = props.role ?? "radio";
  const focus = useFocusMark({});
  const interaction = {
    accessibilityRole: role,
    accessibilityState: { checked: props.selected, disabled: props.disabled === true },
    disabled: props.disabled,
    onPress: props.onPress,
    onFocus: focus.onFocus,
    onBlur: focus.onBlur,
  };
  const row =
    Platform.OS === "android" ? (
      <NavigationRow
        className="bg-grouped-card"
        title={props.title}
        subtitle={props.subtitle}
        leading={
          props.icon ? (
            <SymbolView name={props.icon} size={24} tintColorClassName="accent-icon-muted" />
          ) : (
            props.leading
          )
        }
        trailing={
          props.selected ? (
            <SymbolView name="checkmark" size={20} tintColorClassName="accent-focus" />
          ) : null
        }
        {...interaction}
      />
    ) : (
      <Pressable
        accessibilityLabel={[props.title, props.subtitle].filter(Boolean).join(", ")}
        {...interaction}
        className={cn(
          "min-h-14 flex-row items-center gap-3 bg-grouped-card px-4 py-3 active:bg-subtle",
          !props.isLast && "border-b border-border-subtle",
        )}
        style={{ opacity: props.disabled ? 0.45 : 1 }}
      >
        {props.icon ? (
          <SymbolView
            name={props.icon}
            size={17}
            tintColorClassName="accent-icon-muted"
            type="monochrome"
          />
        ) : (
          (props.leading ?? null)
        )}
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-base font-noli-medium text-foreground" numberOfLines={1}>
            {props.title}
          </Text>
          {props.subtitle ? (
            <Text className="text-xs text-foreground-muted" numberOfLines={1}>
              {props.subtitle}
            </Text>
          ) : null}
        </View>
        {props.selected ? (
          <SymbolView
            name="checkmark"
            size={16}
            tintColorClassName="accent-icon"
            type="monochrome"
            weight="semibold"
          />
        ) : null}
      </Pressable>
    );
  return (
    <View
      className={cn(
        "overflow-hidden",
        props.isFirst && "rounded-t-xl",
        props.isLast && "rounded-b-xl",
      )}
    >
      {row}
      {props.selected ? <SelectionRule /> : null}
      <FocusMark visible={focus.focused} radius={0} />
    </View>
  );
}
