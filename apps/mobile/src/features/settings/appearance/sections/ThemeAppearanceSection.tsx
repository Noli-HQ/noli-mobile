import { msg, useGT, useMessages, type Msg } from "gt-react-native";
import { memo, useState, type ComponentProps, type ReactNode } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";

import { useWorkspaceSettledContentWidth } from "../../../layout/workspace-content-width";
import { ScopedTheme, ScopedVariables } from "uniwind";

import { FocusMark, useFocusMark } from "../../../../components/ui/FocusMark";
import { SymbolView } from "../../../../components/ui/AppSymbol";
import { AppText as Text } from "../../../../components/ui/AppText";
import {
  getMobileThemePreviewColors,
  MOBILE_THEME_OPTIONS,
  type MobileThemeAppearance,
  type MobileThemeId,
  type MobileThemeIds,
  type MobileThemeMode,
} from "../../../../lib/mobileTheme";
import { getMobileUniwindThemeName } from "../../../../lib/mobileThemeRuntime";
import { useFormattingLocale } from "../../../../i18n/formattingLocale";
import { cn } from "../../../../lib/cn";
import { useSystem24HourClock } from "../../../../lib/systemClock";
import { useAppearancePreferences, useDaylightEstimate } from "../AppearancePreferencesProvider";
import { formatDaylightClock, type DaylightReading } from "../dayNight";
import {
  MODE_CARD_GAP,
  modeCardColumns,
  THEME_CARD_GAP,
  themeCardColumns,
} from "./modeCardColumns";

const APPEARANCE_MODES: ReadonlyArray<{
  readonly id: MobileThemeMode;
  readonly label: string | Msg;
}> = [
  { id: "system", label: msg({ context: "appearance follows the system" })`System` },
  { id: "day-night", label: msg`Day and night` },
  { id: "light", label: msg({ context: "light appearance" })`Light` },
  { id: "dark", label: msg({ context: "dark appearance" })`Dark` },
];

/** The desktop swatch uses its own canvas, even when the app is in the other appearance. */
const ThemePreview = memo(function ThemePreview(props: {
  readonly appearance: MobileThemeAppearance;
  readonly themeId: MobileThemeId;
}) {
  const { canvas, accent, swatches } = getMobileThemePreviewColors(props.themeId, props.appearance);
  const borderColor = props.appearance === "dark" ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.12)";
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="size-[56px] justify-between rounded-xl border p-[7px]"
      style={{ backgroundColor: canvas, borderColor }}
    >
      <Text
        allowFontScaling={false}
        className="font-chrome-bold"
        style={{ color: accent, fontSize: 13, lineHeight: 16 }}
      >
        noli
      </Text>
      <View className="flex-row gap-0.5 self-end">
        {swatches.map((color) => (
          <View
            key={color}
            className="size-[8px] border"
            style={{ backgroundColor: color, borderColor }}
          />
        ))}
      </View>
    </View>
  );
});

function AppearanceButton({
  children,
  ...props
}: Omit<ComponentProps<typeof Pressable>, "children"> & { readonly children?: ReactNode }) {
  const focus = useFocusMark(props);
  return (
    <Pressable {...props} onFocus={focus.onFocus} onBlur={focus.onBlur}>
      {children}
      <FocusMark visible={focus.focused} />
    </Pressable>
  );
}

function ThemeCard(props: {
  readonly columns: 1 | 2;
  readonly disabled: boolean;
  readonly darkSelected: boolean;
  readonly label: string;
  readonly lightSelected: boolean;
  readonly onSelectBoth: () => void;
  readonly onSelect: (appearance: MobileThemeAppearance) => void;
  readonly themeId: MobileThemeId;
}) {
  const gt = useGT();
  const choice = (appearance: MobileThemeAppearance, selected: boolean) => (
    <AppearanceButton
      accessibilityHint={
        appearance === "light"
          ? gt`Sets the light appearance only`
          : gt`Sets the dark appearance only`
      }
      accessibilityLabel={
        appearance === "light"
          ? gt`${{ theme: props.label }} light theme`
          : gt`${{ theme: props.label }} dark theme`
      }
      accessibilityRole="button"
      accessibilityState={{ disabled: props.disabled, selected }}
      className={cn(
        "size-[60px] items-center justify-center rounded-xl border-2 active:opacity-70",
        selected ? "border-instrument-lit" : "border-transparent",
      )}
      disabled={props.disabled}
      onPress={() => props.onSelect(appearance)}
    >
      <ThemePreview appearance={appearance} themeId={props.themeId} />
      {selected ? (
        <View className="absolute -bottom-1 -start-1 size-5 items-center justify-center rounded-sm border border-border bg-card">
          <SymbolView
            name={appearance === "light" ? "sun.max" : "moon"}
            size={12}
            tintColorClassName="accent-icon"
            type="monochrome"
            weight="medium"
          />
        </View>
      ) : null}
    </AppearanceButton>
  );

  return (
    <View
      className={cn(
        "grow gap-2 rounded-xl bg-grouped-card px-2 py-3",
        props.columns === 1 ? "basis-full" : "basis-[47%]",
      )}
    >
      <AppearanceButton
        accessibilityHint={gt`Sets both light and dark appearances`}
        accessibilityLabel={gt`${{ theme: props.label }} theme`}
        accessibilityRole="button"
        accessibilityState={{
          disabled: props.disabled,
          selected: props.lightSelected && props.darkSelected,
        }}
        className="absolute inset-0 rounded-xl active:bg-subtle"
        disabled={props.disabled}
        onPress={props.onSelectBoth}
      />
      <View className="flex-row items-center justify-center gap-2 py-1" pointerEvents="box-none">
        {choice("light", props.lightSelected)}
        {choice("dark", props.darkSelected)}
      </View>
      <Text className="min-w-0 px-1 text-base font-noli-medium" pointerEvents="none">
        {props.label}
      </Text>
    </View>
  );
}

function PreviewPane(props: { readonly compact?: boolean; readonly mark?: "sun.max" | "moon" }) {
  return (
    <View className="flex-1 overflow-hidden bg-screen">
      <View
        className={cn("bg-card", props.compact ? "h-[18px] gap-0.5 px-1" : "h-[18px] gap-1 px-1.5")}
      >
        <View className="mt-2 flex-row items-center gap-1">
          <View className="size-1.5 rounded-full bg-primary" />
          <View className="h-1 flex-1 rounded-full bg-foreground-muted" />
        </View>
      </View>
      <View
        className={
          props.compact ? "flex-1 justify-between px-1 py-2" : "flex-1 justify-between px-1.5 py-2"
        }
      >
        <View className="gap-1">
          <View className="h-1.5 w-[72%] rounded-full bg-subtle-strong" />
          <View className="h-1.5 w-[46%] rounded-full bg-subtle-strong" />
        </View>
        <View className="items-end gap-1 pb-2">
          <View className="h-3 w-[78%] rounded-full bg-user-bubble" />
          <View className="h-1 w-[38%] rounded-full bg-foreground-muted" />
        </View>
      </View>
      {props.mark ? (
        <View className="absolute inset-0 items-center justify-center" pointerEvents="none">
          <SymbolView
            name={props.mark}
            size={12}
            tintColorClassName="accent-icon"
            type="monochrome"
            weight="medium"
          />
        </View>
      ) : null}
    </View>
  );
}

function ModePreview(props: { readonly mode: MobileThemeMode; readonly themeIds: MobileThemeIds }) {
  const { themeVariablesByAppearance } = useAppearancePreferences();
  if (props.mode === "system" || props.mode === "day-night") {
    // Both follow light and dark; Day and night marks its halves with the sun and the moon.
    const dayNight = props.mode === "day-night";
    return (
      <View className="h-24 w-14 self-center rounded-xl border-[1.5px] border-border bg-drawer p-[3px]">
        <View className="flex-1 flex-row overflow-hidden rounded-xl">
          <ScopedTheme theme={getMobileUniwindThemeName(props.themeIds.light, "light")}>
            <ScopedVariables variables={themeVariablesByAppearance.light}>
              <PreviewPane compact mark={dayNight ? "sun.max" : undefined} />
            </ScopedVariables>
          </ScopedTheme>
          <ScopedTheme theme={getMobileUniwindThemeName(props.themeIds.dark, "dark")}>
            <ScopedVariables variables={themeVariablesByAppearance.dark}>
              <PreviewPane compact mark={dayNight ? "moon" : undefined} />
            </ScopedVariables>
          </ScopedTheme>
        </View>
        <View className="absolute bottom-[6px] left-1/2 h-1 w-4 -translate-x-1/2 rounded-full bg-foreground-muted" />
      </View>
    );
  }

  return (
    <ScopedTheme theme={getMobileUniwindThemeName(props.themeIds[props.mode], props.mode)}>
      <View className="h-24 w-14 self-center rounded-xl border-[1.5px] border-border bg-drawer p-[3px]">
        <View className="flex-1 flex-row overflow-hidden rounded-xl">
          <ScopedVariables variables={themeVariablesByAppearance[props.mode]}>
            <PreviewPane />
          </ScopedVariables>
        </View>
        <View className="absolute bottom-[6px] left-1/2 h-1 w-4 -translate-x-1/2 rounded-full bg-foreground-muted" />
      </View>
    </ScopedTheme>
  );
}

function ModeCard(props: {
  /** A card's width two by two; four across share the row. */
  readonly width: number | undefined;
  readonly disabled: boolean;
  readonly label: string;
  readonly mode: MobileThemeMode;
  readonly onPress: () => void;
  readonly selected: boolean;
  readonly themeIds: MobileThemeIds;
}) {
  const gt = useGT();
  return (
    <AppearanceButton
      accessibilityLabel={gt`${{ mode: props.label }} appearance`}
      {...(props.mode === "day-night"
        ? { accessibilityHint: gt`Follows daylight estimated from your time zone.` }
        : {})}
      accessibilityRole="radio"
      accessibilityState={{ checked: props.selected, disabled: props.disabled }}
      style={props.width === undefined ? undefined : { width: props.width }}
      className={cn(
        "min-w-0 gap-2 rounded-xl border-2 p-2 active:opacity-70",
        props.width === undefined && "flex-1",
        props.selected ? "border-instrument-lit bg-subtle" : "border-transparent bg-grouped-card",
      )}
      disabled={props.disabled}
      onPress={props.onPress}
    >
      <ModePreview mode={props.mode} themeIds={props.themeIds} />
      <Text
        className={
          props.selected
            ? "text-center font-chrome-medium text-chrome text-foreground"
            : "text-center font-chrome-medium text-chrome text-foreground-muted"
        }
      >
        {props.label}
      </Text>
    </AppearanceButton>
  );
}

/** Reads the estimate here, not in the section, so a new day's times re-render only the readout. */
function DaylightEstimate() {
  const daylight = useDaylightEstimate();
  return daylight === null ? null : <DaylightReadout daylight={daylight} />;
}

/** Today's estimate as a readout, then what it follows (the desktop's copy). */
function DaylightReadout(props: { readonly daylight: DaylightReading }) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const { polar, basis, sunrise, sunset, timeZone } = props.daylight;
  const is24Hour = useSystem24HourClock();
  const from = formatDaylightClock(sunrise, locale, is24Hour);
  const to = formatDaylightClock(sunset, locale, is24Hour);
  const estimate =
    polar === "day"
      ? gt`Daylight all day, ${{ timeZone }}`
      : polar === "night"
        ? gt`Dark all day, ${{ timeZone }}`
        : basis === "fallback"
          ? gt`Estimated daylight ${{ from }} to ${{ to }}`
          : gt`Approximate daylight ${{ from }} to ${{ to }}, ${{ timeZone }}`;
  return (
    <View className="gap-1 px-2">
      <Text className="font-chrome text-chrome-sm text-foreground-muted">{estimate}</Text>
      <Text className="text-sm text-foreground-muted">
        {gt`Follows daylight estimated from your time zone.`}
      </Text>
    </View>
  );
}

function SectionLabel({ children }: { readonly children: string }) {
  return <Text className="px-2 font-chrome text-chrome text-foreground-muted">{children}</Text>;
}

export function ThemeAppearanceSection() {
  const gt = useGT();
  const m = useMessages();
  const {
    appearance: { baseFontSize },
    isReady,
    setThemeIdForAppearance,
    setThemeIdForBothAppearances,
    setThemeMode,
    themeIds,
    themeMode,
  } = useAppearancePreferences();
  const { width: windowWidth, fontScale } = useWindowDimensions();
  // Until the row reports its width, its pane's settled width (a split view's, where the layout
  // knows it) or the window, less the Appearance page's px-5 padding, stands in.
  const paneWidth = useWorkspaceSettledContentWidth() ?? windowWidth;
  const [modeRowWidth, setModeRowWidth] = useState(paneWidth - 40);
  const modeColumns = modeCardColumns(modeRowWidth, baseFontSize, fontScale);
  const themeColumns = themeCardColumns(modeRowWidth, baseFontSize, fontScale);
  const modeCardWidth =
    modeColumns === 4 ? undefined : Math.floor((modeRowWidth - MODE_CARD_GAP) / 2);

  return (
    <View className="gap-6">
      <View className="gap-2">
        <SectionLabel>{gt`Color scheme`}</SectionLabel>
        <View
          accessibilityRole="radiogroup"
          className="flex-row flex-wrap gap-2"
          onLayout={(event) => setModeRowWidth(event.nativeEvent.layout.width)}
        >
          {APPEARANCE_MODES.map((mode) => (
            <ModeCard
              width={modeCardWidth}
              disabled={!isReady}
              key={mode.id}
              label={m(mode.label)}
              mode={mode.id}
              onPress={() => setThemeMode(mode.id)}
              selected={mode.id === themeMode}
              themeIds={themeIds}
            />
          ))}
        </View>
        {themeMode === "day-night" ? <DaylightEstimate /> : null}
      </View>

      <View className="gap-3">
        <SectionLabel>{gt`Themes`}</SectionLabel>
        <View className="flex-row flex-wrap" style={{ gap: THEME_CARD_GAP }}>
          {MOBILE_THEME_OPTIONS.map((theme) => (
            <ThemeCard
              columns={themeColumns}
              disabled={!isReady}
              key={theme.id}
              label={theme.label}
              darkSelected={theme.id === themeIds.dark}
              lightSelected={theme.id === themeIds.light}
              onSelect={(appearance) => setThemeIdForAppearance(appearance, theme.id)}
              onSelectBoth={() => setThemeIdForBothAppearances(theme.id)}
              themeId={theme.id}
            />
          ))}
        </View>
      </View>
    </View>
  );
}
