import Svg, { Circle, Path } from "react-native-svg";
import { useGlyphColor } from "./BrailleGlyph";

/** The dashed clock from desktop components/brand/WaitingIcon, on its 24-unit grid. */
export function WaitingIcon({ tintColorClassName }: { readonly tintColorClassName: string }) {
  const color = useGlyphColor(tintColorClassName);
  return (
    <Svg
      width={14}
      height={14}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Circle cx={12} cy={12} r={8.625} strokeDasharray="3 3" />
      <Path d="M12 6.75V12l3.75 2.25" />
    </Svg>
  );
}
