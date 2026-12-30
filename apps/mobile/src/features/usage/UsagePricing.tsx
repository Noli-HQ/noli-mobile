import { useAtomValueWhileVisible } from "../home/home-route-visibility";
import { accountDriverKind, type AccountRecord } from "@noli/contracts/accounts";
import { AuthOrchestrationReadScope, AuthSettingsWriteScope } from "@noli/contracts/auth";
import type { EnvironmentId } from "@noli/contracts/baseSchemas";
import { DEFAULT_SERVER_SETTINGS } from "@noli/contracts/settings";
import { formatUsd } from "@noli/shared/usageFormat";
import * as Atom from "effect/reactivity/Atom";
import { useGT } from "gt-react-native";
import { useLayoutEffect, useRef, useState } from "react";
import { View } from "react-native";

import { ProviderIcon } from "../../components/ProviderIcon";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text, AppTextInput } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ControlPill } from "../../components/ui/ControlPill";
import * as Dialog from "../../components/ui/Dialog";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { ListRow } from "../../components/ui/ListRow";
import { ListRowLayout } from "../../components/ui/ListRowLayout";
import { Menu } from "../../components/ui/Menu";
import { RowPressable } from "../../components/ui/RowPressable";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import { useFormattingLocale } from "../../i18n/formattingLocale";
import { accounts } from "../../state/accounts";
import { appAtomRegistry } from "../../state/atom-registry";
import { environmentPresentations } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { environmentSession, sessionHasScope } from "../../state/session";
import type { EnvironmentUsageStatus } from "../../state/usage";
import { usageAnswer } from "../../state/usage-answer";
import { useAtomCommand } from "../../state/use-atom-command";
import { SettingsSection } from "../settings/components/SettingsSection";
import {
  isSubscription,
  modelPriceDraft,
  planPriceDraft,
  planPriceEdit,
  planPriceAccepted,
  pricePermissions,
  type PriceDraft,
  type PriceIssue,
  type PricingTarget,
} from "./priceEdits";

// Subscribe only while expanded and only on the chosen machine. A reconnect can
// briefly leave a previous server's projection alongside the new bootstrap config.
const pricingAtom = Atom.family((environmentId: EnvironmentId) =>
  Atom.make((get) => {
    const connected =
      get(environmentPresentations.connectionAtom(environmentId))?.phase === "connected";
    const projection = usageAnswer(
      get(serverEnvironment.configProjection({ environmentId, input: {} })),
    );
    const session = get(environmentSession.sessionStateAtom(environmentId));
    const config = get(serverEnvironment.configValueAtom(environmentId));
    const ready =
      connected &&
      projection?.source === "live" &&
      projection.config.settings === config?.settings &&
      session._tag === "Success" &&
      !session.waiting &&
      session.value.authenticated;
    const view =
      ready && sessionHasScope(session, AuthOrchestrationReadScope)
        ? usageAnswer(get(accounts.list({ environmentId, input: {} })))
        : null;
    const policy = config?.managedPolicy;
    return {
      environmentId,
      connected,
      ready,
      sessionId: session._tag === "Success" ? (session.value.sessionId ?? null) : null,
      writable:
        ready &&
        sessionHasScope(session, AuthSettingsWriteScope) &&
        get(serverEnvironment.updateSettings.permissionAtom(environmentId)),
      settings: config?.settings ?? DEFAULT_SERVER_SETTINGS,
      policy,
      supportsPrices: config?.environment.capabilities.usagePriceOverrides === true,
      supportsMappings: config?.environment.capabilities.usageModelAliases === true,
      subscriptions:
        view !== null ? view.accounts.filter((account) => isSubscription(account, policy)) : null,
    } satisfies PricingTarget & { connected: boolean; ready: boolean };
  }).pipe(Atom.withLabel(`mobile-usage:pricing:${environmentId}`)),
);

interface PricingProps {
  readonly hidden: boolean;
  readonly visible: boolean;
  readonly environments: readonly EnvironmentUsageStatus[];
  readonly onSaved: () => void;
}

export function UsagePricing({ environments, onSaved, hidden, visible }: PricingProps) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState<EnvironmentId | null>(null);
  const [draft, setPriceDraft] = useState<PriceDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const setDraft = (next: PriceDraft | null) => {
    setError(null);
    setPriceDraft(next);
  };
  const [pending, setPending] = useState(false);
  const choices = expanded
    ? environments.map((entry) => ({
        ...entry,
        label: environments.some((other) => other !== entry && other.label === entry.label)
          ? `${entry.label} (${entry.environmentId})`
          : entry.label,
      }))
    : environments;
  const active = draft
    ? choices.find((entry) => entry.environmentId === draft.environmentId)
    : (choices.find((entry) => entry.environmentId === selected) ?? choices[0]);
  const environmentId = draft?.environmentId ?? active?.environmentId;
  if (!environmentId || hidden) return null;
  const title = gt`Model and plan prices`;
  return (
    <SettingsSection>
      <RowPressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded, disabled: pending }}
        disabled={pending}
        onPress={() => setExpanded(!expanded)}
      >
        <ListRowLayout
          label={title}
          accessory={
            <SymbolView
              name={expanded ? "chevron.down" : "chevron.right"}
              size={16}
              tintColorClassName="accent-chevron"
            />
          }
        />
      </RowPressable>
      {expanded ? (
        <>
          <ListRowLayout
            label={gt`Machine`}
            description={draft || choices.length < 2 ? (active?.label ?? environmentId) : undefined}
            accessory={
              !draft && active && choices.length > 1 ? (
                <Menu
                  accessible
                  accessibilityRole="button"
                  accessibilityLabel={gt`Machine, ${{ machine: active.label }}`}
                  actions={choices.map((entry) => ({
                    id: entry.environmentId,
                    title: entry.label,
                    state: entry.environmentId === environmentId ? "on" : "off",
                  }))}
                  onPressAction={({ nativeEvent }) => {
                    const choice = choices.find(
                      (entry) => entry.environmentId === nativeEvent.event,
                    );
                    if (choice) setSelected(choice.environmentId);
                  }}
                >
                  <ControlPill variant="pill" label={active.label} />
                </Menu>
              ) : undefined
            }
          />
          {draft ? (
            <PriceEditor
              visible={visible}
              active={active}
              draft={draft}
              setDraft={setDraft}
              error={error}
              setError={setError}
              pending={pending}
              setPending={setPending}
              onSaved={onSaved}
            />
          ) : (
            <PriceRows visible={visible} environmentId={environmentId} onEdit={setDraft} />
          )}
        </>
      ) : null}
    </SettingsSection>
  );
}

function subscriptionLabel(target: PricingTarget, account: Pick<AccountRecord, "id" | "label">) {
  return target.subscriptions?.some(
    (other) => other.id !== account.id && other.label === account.label,
  )
    ? `${account.label} (${account.id})`
    : account.label;
}

function PriceRows({
  visible,
  environmentId,
  onEdit,
}: {
  readonly environmentId: EnvironmentId;
  readonly visible: boolean;
  readonly onEdit: (draft: PriceDraft) => void;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const target = useAtomValueWhileVisible(pricingAtom(environmentId), visible);
  if (!target.ready) {
    return <ListRowLayout label={target.connected ? gt`Prices not loaded` : gt`Offline`} />;
  }
  const allowed = pricePermissions(target);
  const { usagePriceOverrides, usageModelAliases, accountPlanPrices } = target.settings;
  const models = [
    ...new Set([...Object.keys(usagePriceOverrides), ...Object.keys(usageModelAliases)]),
  ].sort();
  return (
    <>
      {models.length > 0 ? (
        <Text className="px-4 pt-2 font-chrome-medium text-chrome text-foreground-muted">
          {gt`USD per million tokens`}
        </Text>
      ) : null}
      {models.map((model) => {
        const draft = modelPriceDraft(target, model);
        const { price, mapping } = draft.initial;
        const description = mapping
          ? gt`Maps to ${{ model: mapping }}`
          : gt`Input ${{ input: draft.input }}, output ${{ output: draft.output }}`;
        return (
          <ListRow
            key={model}
            leading={<ProviderIcon model={model} provider={null} size={22} />}
            label={model}
            description={description}
            disabled={Boolean((price && !allowed.prices) || (mapping && !allowed.mappings))}
            onPress={() => onEdit(draft)}
          />
        );
      })}
      {allowed.prices || allowed.mappings ? (
        <ListActionRow
          icon="plus"
          label={gt`Add model`}
          onPress={() => onEdit(modelPriceDraft(target))}
        />
      ) : (
        <ListRowLayout
          label={
            target.supportsPrices
              ? gt`Read-only access`
              : gt`Update the server to edit model prices.`
          }
        />
      )}
      {target.subscriptions?.length ? (
        <Text className="px-4 pt-2 font-chrome-medium text-chrome text-foreground-muted">
          {gt`Monthly plan prices`}
        </Text>
      ) : null}
      {target.subscriptions?.map((account) => {
        const price = accountPlanPrices[account.id];
        return (
          <ListRow
            key={account.id}
            leading={
              <ProviderIcon
                standsFor="account"
                provider={accountDriverKind(account.kind)}
                size={22}
              />
            }
            label={subscriptionLabel(target, account)}
            description={account.identity.plan}
            detail={price === undefined ? gt`Not set` : formatUsd(price, locale)}
            disabled={!allowed.plans}
            onPress={() => onEdit(planPriceDraft(target, account))}
          />
        );
      })}
    </>
  );
}

function usePriceIssue() {
  const gt = useGT();
  return (issue: PriceIssue) => {
    switch (issue) {
      case "unavailable":
        return gt`This machine is unavailable or read-only.`;
      case "changed":
        return gt`The account, session or price changed. Reopen the editor to use the latest values.`;
      case "duplicate":
        return gt`This model already has a price or mapping. Edit its row instead.`;
      case "model":
        return gt`Enter a model ID.`;
      case "mapping":
        return gt`Enter the model ID to map to.`;
      case "cycle":
        return gt`Model mappings cannot form a cycle.`;
      case "rates":
        return gt`Enter input and output prices. All rates must be zero or higher.`;
      case "monthly":
        return gt`Enter a monthly price greater than zero.`;
      case "unchanged":
        return null;
    }
  };
}

function PriceEditor({
  visible,
  active,
  draft,
  setDraft,
  error,
  setError,
  pending,
  setPending,
  onSaved,
}: {
  readonly active: EnvironmentUsageStatus | undefined;
  readonly draft: PriceDraft;
  readonly setDraft: (value: PriceDraft | null) => void;
  readonly error: string | null;
  readonly setError: (value: string | null) => void;
  readonly visible: boolean;
  readonly pending: boolean;
  readonly setPending: (value: boolean) => void;
  readonly onSaved: () => void;
}) {
  const gt = useGT();
  const issueText = usePriceIssue();
  const target = useAtomValueWhileVisible(pricingAtom(draft.environmentId), visible);
  const allowed = pricePermissions(target);
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, {
    reportFailure: false,
    reportDefect: false,
  });
  const saving = useRef(false);
  const current = useRef<PriceDraft | null>(null);
  // oxlint-disable-next-line noli/no-unreasoned-state-sync -- A native removal dialog can outlive its draft or machine filter. Revoke its callback on change or unmount.
  useLayoutEffect(() => {
    current.current = active && visible ? draft : null;
    return () => {
      current.current = null;
    };
  }, [active, draft, visible]);

  const check = planPriceEdit(target, draft);
  const issue = !active || !target.ready ? "unavailable" : "issue" in check ? check.issue : null;
  const blocked = issue === "unavailable" || issue === "changed";
  const canRemove =
    draft.kind === "plan" ? draft.initial !== undefined : draft.initial.model !== "";
  const name = draft.kind === "plan" ? subscriptionLabel(target, draft.account) : draft.model;
  const save = async (remove: boolean) => {
    if (pending || saving.current || current.current !== draft) return;
    const live = appAtomRegistry.get(pricingAtom(draft.environmentId));
    const edit = planPriceEdit(live, draft, remove);
    if ("issue" in edit) {
      setError(issueText(edit.issue));
      return;
    }
    saving.current = true;
    setPending(true);
    setError(null);
    const result = await updateSettings({
      environmentId: draft.environmentId,
      input: { patch: edit.patch },
    }).finally(() => {
      saving.current = false;
      setPending(false);
    });
    if (result._tag !== "Success" || !planPriceAccepted(edit.patch, result.value)) {
      setError(gt`Could not save. Try again.`);
      return;
    }
    setDraft(null);
    onSaved();
  };
  const change = (next: PriceDraft) => {
    if (pending || saving.current) return;
    setDraft(next);
  };
  const message = blocked ? issueText(issue) : error;
  return (
    <View className="gap-3 px-4 pb-4">
      {draft.kind === "model" ? (
        <ModelFields
          draft={draft}
          disabled={pending}
          showModes={allowed.prices && allowed.mappings}
          models={[
            ...(active?.summary?.buckets.map((bucket) => bucket.model) ?? []),
            ...Object.keys(target.settings.usagePriceOverrides),
            ...Object.keys(target.settings.usageModelAliases),
            ...Object.values(target.settings.usageModelAliases),
          ]}
          onChange={change}
        />
      ) : (
        <>
          <Text textRole="headline">{name}</Text>
          <PriceField
            label={gt`Monthly plan price (USD)`}
            disabled={pending}
            value={draft.monthly}
            onChange={(monthly) => change({ ...draft, monthly })}
          />
          <Text textRole="footnote" className="text-foreground-muted">
            {gt`The ledger compares your monthly price with the cost of the same usage at API rates.`}
          </Text>
        </>
      )}
      <Text textRole="footnote" className="text-foreground-muted">
        {gt`Prices and mappings may sync to other machines in your fleet.`}
      </Text>
      {message ? (
        <Text accessibilityRole="alert" className="text-danger-foreground">
          {message}
        </Text>
      ) : null}
      <View className="flex-row flex-wrap justify-end gap-2">
        {canRemove ? (
          <Button
            label={gt`Remove`}
            tone="danger"
            disabled={blocked || pending}
            onPress={() => {
              void Dialog.confirm({
                title:
                  draft.kind === "plan"
                    ? gt`Remove monthly price?`
                    : gt`Restore automatic pricing?`,
                message: gt`${{ name }} on ${{ machine: active?.label ?? draft.environmentId }}`,
                confirmText: gt`Remove`,
                destructive: true,
                onConfirm: () => void save(true),
              });
            }}
          />
        ) : null}
        <Button
          label={gt`Cancel`}
          tone="secondary"
          disabled={pending}
          onPress={() => setDraft(null)}
        />
        <Button
          label={gt`Save`}
          tone="primary"
          loading={pending}
          disabled={blocked || pending || issue === "unchanged"}
          onPress={() => void save(false)}
        />
      </View>
    </View>
  );
}

function ModelFields({
  draft,
  disabled,
  showModes,
  models,
  onChange,
}: {
  readonly draft: ReturnType<typeof modelPriceDraft>;
  readonly disabled: boolean;
  readonly showModes: boolean;
  readonly models: readonly string[];
  readonly onChange: (next: PriceDraft) => void;
}) {
  const gt = useGT();
  const choices = [...new Set(models)].sort();
  const inputRate = gt`Input rate`;
  return (
    <>
      {draft.initial.model ? (
        <Text textRole="headline">{draft.initial.model}</Text>
      ) : (
        <PriceField
          label={gt`Model ID`}
          disabled={disabled}
          value={draft.model}
          models={choices}
          onChange={(model) => onChange({ ...draft, model })}
        />
      )}
      {showModes ? (
        <SegmentedControl
          options={[
            { value: "price", label: gt`Custom rates` },
            { value: "mapping", label: gt`Map model` },
          ]}
          selected={draft.mode}
          variant="card"
          onSelect={(mode) => onChange({ ...draft, mode })}
        />
      ) : null}
      {draft.mode === "mapping" ? (
        <PriceField
          label={gt`Map to model ID`}
          disabled={disabled}
          value={draft.mapping}
          models={choices.filter((model) => model !== draft.model.trim())}
          onChange={(mapping) => onChange({ ...draft, mapping })}
        />
      ) : (
        <>
          <Text className="font-chrome-medium text-chrome text-foreground-muted">{gt`USD per million tokens`}</Text>
          <View className="flex-row flex-wrap gap-3">
            <PriceField
              label={gt({ context: "input tokens" })`Input`}
              disabled={disabled}
              value={draft.input}
              onChange={(input) => onChange({ ...draft, input })}
            />
            <PriceField
              label={gt`Output`}
              disabled={disabled}
              value={draft.output}
              onChange={(output) => onChange({ ...draft, output })}
            />
          </View>
          <View className="flex-row flex-wrap gap-3">
            <PriceField
              label={gt`Cache read`}
              disabled={disabled}
              value={draft.read}
              placeholder={inputRate}
              onChange={(read) => onChange({ ...draft, read })}
            />
            <PriceField
              label={gt`Cache write`}
              disabled={disabled}
              value={draft.write}
              placeholder={inputRate}
              onChange={(write) => onChange({ ...draft, write })}
            />
          </View>
        </>
      )}
      <Text textRole="footnote" className="text-foreground-muted">
        {gt`Custom rates apply to transcript estimates. The ledger uses server prices.`}
      </Text>
    </>
  );
}

function PriceField({
  label,
  disabled,
  value,
  models,
  placeholder,
  onChange,
}: {
  readonly label: string;
  readonly disabled: boolean;
  readonly value: string;
  readonly models?: readonly string[];
  readonly placeholder?: string;
  readonly onChange: (value: string) => void;
}) {
  const gt = useGT();
  return (
    <View className="min-w-[45%] grow gap-1">
      <View className="flex-row flex-wrap items-center justify-between gap-1">
        <Text textRole="footnote" className="text-foreground-muted">
          {label}
        </Text>
        {models?.length && !disabled ? (
          <Menu
            accessible
            accessibilityRole="button"
            accessibilityLabel={gt`Choose a recent model`}
            actions={models.map((model) => ({
              id: model,
              title: model,
              state: model === value ? "on" : "off",
            }))}
            onPressAction={({ nativeEvent }) => {
              if (models.includes(nativeEvent.event)) onChange(nativeEvent.event);
            }}
          >
            <ControlPill variant="pill" label={gt`Recent models`} />
          </Menu>
        ) : null}
      </View>
      <AppTextInput
        accessibilityLabel={label}
        editable={!disabled}
        value={value}
        placeholder={placeholder}
        inputMode={models ? "text" : "decimal"}
        autoCapitalize="none"
        autoCorrect={false}
        className="font-chrome text-chrome tabular-nums"
        onChangeText={onChange}
      />
    </View>
  );
}
