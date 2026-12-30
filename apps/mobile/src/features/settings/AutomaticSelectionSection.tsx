import type { RoutingPolicy } from "@noli/contracts/accountRouting";
import { AuthSettingsWriteScope } from "@noli/contracts/auth";
import { AutoEffortCap } from "@noli/contracts/autoSelection";
import { isManagedSettingPath } from "@noli/contracts/managedPolicy";
import { msg, useGT, useMessages } from "gt-react-native";

import { ControlPill } from "../../components/ui/ControlPill";
import { ListRowLayout } from "../../components/ui/ListRowLayout";
import { Menu } from "../../components/ui/Menu";
import { useRoutingPolicyWriter } from "../../state/routing-policy-writes";
import { useEnvironmentScope } from "../../state/session";
import { SettingsSection } from "./components/SettingsSection";
import { SettingsSwitchRow } from "./components/SettingsSwitchRow";
import type { SettingsTarget } from "./settings-environment-filter";

const AUTO_EFFORT_CAPS = {
  low: msg({ context: "reasoning level" })`Low`,
  medium: msg({ context: "reasoning level" })`Medium`,
  high: msg({ context: "reasoning level" })`High`,
  xhigh: msg({ context: "reasoning level" })`Extra High`,
  max: msg({ context: "reasoning level" })`Max`,
} as const satisfies Record<AutoEffortCap, unknown>;

const isAutoEffortCap = (value: unknown): value is AutoEffortCap =>
  AutoEffortCap.literals.some((cap) => cap === value);

export function AutomaticSelectionSection(props: { readonly environment: SettingsTarget }) {
  const gt = useGT();
  const m = useMessages();
  const { environment } = props;
  const config = environment.serverConfig;
  const writable = useEnvironmentScope(environment.environmentId, AuthSettingsWriteScope);
  const { saving, write } = useRoutingPolicyWriter(environment.environmentId);
  const policy: RoutingPolicy = config.settings.accountRouting;
  const updatePolicy = (change: (current: RoutingPolicy) => Partial<RoutingPolicy>) =>
    write((current) => ({ ...current, ...change(current) }));
  if (!config.settings.autoEffortEnabled) return null;
  // A policy that locks the routing settings holds every part of them.
  const readOnly =
    !writable ||
    saving ||
    isManagedSettingPath(environment.serverConfig.managedPolicy, "accountRouting");
  return (
    <SettingsSection title={gt`Automatic effort`}>
      <ListRowLayout
        label={gt`Highest automatic effort`}
        description={gt`Auto effort never chooses a level above this.`}
        disabled={readOnly}
        accessory={
          readOnly ? (
            // A disabled pill opens no menu.
            <ControlPill
              variant="pill"
              label={m(AUTO_EFFORT_CAPS[policy.autoEffort.maxEffort])}
              disabled
            />
          ) : (
            <Menu
              accessible
              accessibilityRole="button"
              accessibilityLabel={gt`Highest automatic effort`}
              title={gt`Highest automatic effort`}
              actions={AutoEffortCap.literals.map((cap) => ({
                id: cap,
                title: m(AUTO_EFFORT_CAPS[cap]),
                state: cap === policy.autoEffort.maxEffort ? "on" : "off",
              }))}
              onPressAction={({ nativeEvent }) => {
                const maxEffort = nativeEvent.event;
                if (!isAutoEffortCap(maxEffort)) return;
                updatePolicy((current) => ({ autoEffort: { ...current.autoEffort, maxEffort } }));
              }}
            >
              <ControlPill
                variant="pill"
                label={m(AUTO_EFFORT_CAPS[policy.autoEffort.maxEffort])}
              />
            </Menu>
          )
        }
      />
      <SettingsSwitchRow
        label={gt`Auto for new threads`}
        subtitle={gt`Start new threads with automatic reasoning effort when the model supports it.`}
        value={policy.autoEffort.forNewThreads}
        disabled={readOnly}
        onValueChange={(forNewThreads) =>
          updatePolicy((current) => ({ autoEffort: { ...current.autoEffort, forNewThreads } }))
        }
      />
    </SettingsSection>
  );
}
