import { View } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";

/** Noli's edged prompt and lit gutter mark. Neither changes the bubble's text measure. */
export function SentPromptMark() {
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="absolute inset-0 rounded-xl border border-border"
    >
      <Text
        allowFontScaling={false}
        className="absolute font-chrome-bold text-lg text-instrument-lit-ink"
        style={{ start: -20, top: 8, lineHeight: 24 }}
      >
        ›
      </Text>
    </View>
  );
}
