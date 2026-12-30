import Svg, { Circle } from "react-native-svg";

import { useAppearancePreferences } from "../../features/settings/appearance/AppearancePreferencesProvider";

const SOLID_DOTS = new Set([3, 4, 5, 7]);
const DOTS = Array.from({ length: 9 }, (_, index) => ({
  index,
  cx: 3 + 9 * (index % 3),
  cy: 3 + 9 * Math.floor(index / 3),
  opacity: SOLID_DOTS.has(index) ? 1 : 0.25,
}));

/** Official 3×3 Tailscale dot mark matching Desktop's `TailscaleIcon`. */
export function TailscaleMark(props: { readonly size?: number; readonly color?: string }) {
  const { themeVariables } = useAppearancePreferences();
  const size = props.size ?? 20;
  const fill = props.color ?? themeVariables["--color-foreground"];
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {DOTS.map((dot) => (
        <Circle
          key={dot.index}
          cx={dot.cx}
          cy={dot.cy}
          r={3}
          fill={fill}
          fillOpacity={dot.opacity}
        />
      ))}
    </Svg>
  );
}
