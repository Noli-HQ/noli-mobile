import { AUTO_EFFORT_CHOICE_ID } from "@noli/contracts/autoSelection";
import type { ProviderOptionDescriptor } from "@noli/contracts/model";
import { isReasoningSelect } from "@noli/client-runtime/model-traits";
import { effortMeterRank } from "../../lib/effortMeter";
import { SymbolView } from "../ui/AppSymbol";
import { BRAILLE_CELL, ICON_DOT_RADIUS } from "@noli/shared/brand/braille";
import {
  EFFORT_RAINBOW_COLORS,
  EFFORT_RAINBOW_RANK,
  type EffortRank,
} from "@noli/shared/brand/effort";
import { EFFORT_METER_PATTERNS, effortMeterStep } from "@noli/shared/brand/meter";
import Animated, { interpolateColor, useAnimatedStyle } from "react-native-reanimated";
import { View } from "react-native";

import { BrailleGlyph } from "./BrailleGlyph";
import { brandClock } from "./clock";
import { useMotif } from "./useMotif";

export function EffortGlyph(props: {
  readonly descriptor: ProviderOptionDescriptor | undefined;
  readonly level: string | null;
  readonly size: number;
}) {
  if (!props.descriptor || !isReasoningSelect(props.descriptor)) return null;
  if (props.level === AUTO_EFFORT_CHOICE_ID) {
    return <SymbolView name="wand.and.stars" size={props.size} tintColorClassName="accent-icon" />;
  }
  const rank = effortMeterRank(props.descriptor, props.level);
  return rank === undefined ? null : <EffortMeter rank={rank} size={props.size} />;
}

/** The label names the effort level for accessibility. This is the same cell as the web meter. */
export function EffortMeter(props: {
  readonly rank: EffortRank;
  readonly size: number;
  readonly still?: boolean;
}) {
  if (props.rank === EFFORT_RAINBOW_RANK)
    return <Rainbow size={props.size} still={Boolean(props.still)} />;
  return (
    <BrailleGlyph
      pattern={EFFORT_METER_PATTERNS[effortMeterStep(props.rank)]!}
      size={props.size}
      tintColorClassName="accent-foreground"
      unlit
    />
  );
}

const cycle = [...EFFORT_RAINBOW_COLORS, EFFORT_RAINBOW_COLORS[0]];

/** Top rank has four colour phases, one per row, on the shared clock. */
function Rainbow(props: { readonly size: number; readonly still: boolean }) {
  const animate = useMotif(!props.still);
  const scale = props.size / BRAILLE_CELL.height;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: BRAILLE_CELL.width * scale, height: props.size }}
    >
      {BRAILLE_CELL.rows.map((cy, index) => {
        const row = BRAILLE_CELL.rows.length - 1 - index;
        const diameter = ICON_DOT_RADIUS * 2 * scale;
        return (
          <View
            key={cy}
            className="absolute inset-x-0 flex-row justify-around"
            style={{ top: (cy - ICON_DOT_RADIUS) * scale }}
          >
            {animate ? (
              <CyclingDots diameter={diameter} row={row} />
            ) : (
              BRAILLE_CELL.columns.map((cx) => (
                <View
                  key={cx}
                  style={{
                    width: diameter,
                    height: diameter,
                    borderRadius: diameter / 2,
                    backgroundColor: EFFORT_RAINBOW_COLORS[row],
                  }}
                />
              ))
            )}
          </View>
        );
      })}
    </View>
  );
}

function CyclingDots({ diameter, row }: { readonly diameter: number; readonly row: number }) {
  const phase = brandClock.effort;
  const style = useAnimatedStyle(() => ({
    width: diameter,
    height: diameter,
    borderRadius: diameter / 2,
    backgroundColor: interpolateColor(
      (phase.value + row) % EFFORT_RAINBOW_COLORS.length,
      [0, 1, 2, 3, 4],
      cycle,
    ),
  }));
  return BRAILLE_CELL.columns.map((cx) => <Animated.View key={cx} style={style} />);
}
