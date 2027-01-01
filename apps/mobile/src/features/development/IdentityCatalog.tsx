import { View } from "react-native";
import { ProviderIcon, ProviderInstanceIcon } from "../../components/ProviderIcon";
import { AppText } from "../../components/ui/AppText";

const AGENTS = ["codex", "claudeAgent", "antigravity", "opencode"] as const;

export function IdentityCatalog() {
  return (
    <View className="gap-3" testID="catalog.identity">
      {(["agent", "account"] as const).map((kind) => (
        <View className="flex-row flex-wrap items-center gap-3" key={kind}>
          <AppText className="w-20 text-sm text-foreground-muted">
            {kind === "agent" ? "Agents" : "Accounts"}
          </AppText>
          {AGENTS.map((provider) => (
            <ProviderIcon key={provider} provider={provider} standsFor={kind} size={21} />
          ))}
        </View>
      ))}
      <View className="flex-row flex-wrap items-center gap-3">
        <AppText className="w-20 text-sm text-foreground-muted">Models</AppText>
        {["mistral-5-nano", "qwen3:32b", "deepseek-v4", "dory-2-128k"].map((model) => (
          <ProviderIcon key={model} provider="opencode" model={model} size={21} />
        ))}
        <ProviderInstanceIcon provider="codex" displayName="Work" size={16} showBadge />
        <ProviderInstanceIcon
          provider="claudeAgent"
          displayName="Home"
          size={16}
          showBadge
          accentColor="#65d5c1"
        />
      </View>
    </View>
  );
}
