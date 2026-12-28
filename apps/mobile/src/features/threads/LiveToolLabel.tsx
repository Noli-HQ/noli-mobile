import { useViewabilityAmount } from "@legendapp/list/react-native";
import { useCallback, useContext, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useDerivedValue } from "react-native-reanimated";
import Svg, { Circle, Line } from "react-native-svg";

import { brandClock } from "../../components/brand/clock";
import { useMotif } from "../../components/brand/useMotif";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { ThreadMediaVisibleContext } from "./ThreadMarkdownVideo";
import { WorkLogLabel } from "./work-log-layout";
import { SCAN_BAND_WIDTH, SCAN_DOT_PITCH, scanBandOffset } from "./work-log-motif";

const bandDots = Array.from({ length: SCAN_BAND_WIDTH / SCAN_DOT_PITCH }, (_, index) => {
  const cx = (index + 0.5) * SCAN_DOT_PITCH;
  return { cx, opacity: 1 - Math.abs((2 * cx) / SCAN_BAND_WIDTH - 1) };
});

/** The label never flashes. A three-point dotted rule sits in the gap below its baseline. */
export function LiveToolLabel(props: { readonly label: string; readonly nested?: boolean }) {
  const feedVisible = useContext(ThreadMediaVisibleContext);
  return (
    <View className="min-w-0 flex-1 flex-row">
      <WorkLogLabel>{props.label}</WorkLogLabel>
      {feedVisible ? props.nested ? <NestedToolScan /> : <ToolScan /> : null}
    </View>
  );
}

// An open group scrolls independently inside a single visible feed item.
function NestedToolScan() {
  const [visible, setVisible] = useState(false);
  useViewabilityAmount(useCallback((token) => setVisible(token.sizeVisible > 0), []));
  return visible ? <ToolScan /> : null;
}

function ToolScan() {
  const { themeVariables } = useAppearancePreferences();
  const [width, setWidth] = useState(0);
  const animate = useMotif(width > 0);
  return (
    <View
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.track}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    >
      <Svg width="100%" height={3}>
        <Line
          x1={SCAN_DOT_PITCH / 2}
          x2="100%"
          y1={1.5}
          y2={1.5}
          stroke={themeVariables["--color-instrument-unlit"]}
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeDasharray={[0.1, SCAN_DOT_PITCH - 0.1]}
        />
      </Svg>
      {animate ? (
        <ScanningBand width={width} color={themeVariables["--color-instrument-lit"]} />
      ) : null}
    </View>
  );
}

// The brand clock runs on the UI thread. Only a changed step updates this one native transform.
function ScanningBand({ width, color }: { readonly width: number; readonly color: string }) {
  const time = brandClock.time;
  const offset = useDerivedValue(() => scanBandOffset(time.value, width));
  const position = useAnimatedStyle(() => ({ transform: [{ translateX: offset.value }] }));
  return (
    <Animated.View style={[styles.band, position]}>
      <Svg width={SCAN_BAND_WIDTH} height={3}>
        {bandDots.map(({ cx, opacity }) => (
          <Circle key={cx} cx={cx} cy={1.5} r={0.95} fill={color} opacity={opacity} />
        ))}
      </Svg>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  track: { position: "absolute", left: 0, right: 0, bottom: -2, height: 3, overflow: "hidden" },
  band: { position: "absolute", top: 0, left: 0, width: SCAN_BAND_WIDTH, height: 3 },
});
