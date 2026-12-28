import { useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";

import { AppText } from "../../components/ui/AppText";
import { FocusMark, useFocusMark } from "../../components/ui/FocusMark";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { traceDrawing, traceIndex } from "./usageTrace";

export function UsageTrace(props: {
  readonly label: string;
  readonly values: readonly (readonly number[])[];
  readonly colors: readonly string[];
  readonly height: number;
  readonly date: (index: number) => string;
  readonly describe: (index: number) => string;
}) {
  const { themeVariables } = useAppearancePreferences();
  const [width, setWidth] = useState(0);
  const [selection, setSelection] = useState<number | null>(null);
  const focus = useFocusMark({});
  const { values, height, date, describe } = props;
  const drawing = useMemo(() => traceDrawing(values, width, height), [values, width, height]);
  const last = values.length - 1;
  if (last < 0) return null;
  const selected = selection === null ? null : Math.min(selection, last);
  const active = selected ?? last;
  const detail = [date(active), describe(active)].join(", ");
  return (
    <View className="gap-2">
      <Pressable
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={props.label}
        accessibilityValue={{ min: 0, max: last, now: active, text: detail }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={({ nativeEvent }) => {
          if (nativeEvent.actionName === "increment") setSelection(Math.min(last, active + 1));
          if (nativeEvent.actionName === "decrement") setSelection(Math.max(0, active - 1));
        }}
        onFocus={focus.onFocus}
        onBlur={focus.onBlur}
        onLayout={(event) => setWidth(Math.floor(event.nativeEvent.layout.width))}
        onPress={({ nativeEvent }) => {
          const index = traceIndex(nativeEvent.locationX, width, values.length);
          setSelection(selected === index ? null : index);
        }}
        style={{ height }}
      >
        {drawing ? (
          <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            <Svg width={width} height={height}>
              {selected === null ? null : (
                <Rect
                  x={drawing.slot * selected}
                  width={drawing.slot}
                  height={height}
                  fill={themeVariables["--color-instrument-lit"]}
                  opacity={0.18}
                />
              )}
              {drawing.paths.map(([ink, path]) => (
                <Path
                  key={ink}
                  d={path}
                  fill="none"
                  stroke={props.colors[ink] ?? themeVariables["--color-instrument-unlit"]}
                  strokeWidth={drawing.radius * 2}
                  strokeLinecap="round"
                />
              ))}
            </Svg>
          </View>
        ) : null}
        <FocusMark visible={focus.focused} />
      </Pressable>
      {selected === null ? (
        <View className="flex-row flex-wrap justify-between gap-2">
          <AppText className="font-chrome text-chrome-sm text-foreground-muted">{date(0)}</AppText>
          {last > 0 ? (
            <AppText className="font-chrome text-chrome-sm text-foreground-muted">
              {date(last)}
            </AppText>
          ) : null}
        </View>
      ) : (
        <AppText accessible={false} className="font-chrome text-chrome-sm text-foreground">
          {detail}
        </AppText>
      )}
    </View>
  );
}
