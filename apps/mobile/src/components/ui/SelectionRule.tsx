import { View } from "react-native";

/**
 * A checked row or open thread carries Noli's lit rule at its leading edge, including in RTL.
 * A view keeps the rule on Android versions without inset shadows.
 */
export function SelectionRule() {
  return (
    <View
      pointerEvents="none"
      className="absolute inset-y-0 w-[2px] bg-instrument-lit"
      style={{ start: 0 }}
    />
  );
}
