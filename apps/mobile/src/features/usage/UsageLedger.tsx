import { formatModelSlugName } from "@noli/shared/model";
import { useAtomValueWhileVisible } from "../home/home-route-visibility";
import { NativeWorkspaceTabActivityContext } from "../../native/v5-workspace-context";
import { environmentServerConfigsAtom } from "../../state/server";
import type { EnvironmentUsageStatus } from "../../state/usage";
import { judgeRows } from "./judgeSources";
import type { FleetLedger } from "@noli/client-runtime/state/fleet-ledger";
import type {
  FleetUsageGroupBy,
  FleetUsagePeriod,
  FleetUsagePlanValue,
  FleetUsagePlanValues,
  FleetUsageSummary,
} from "@noli/contracts/fleetUsage";
import { formatCount, formatLocale, formatTokens, formatUsd } from "@noli/shared/usageFormat";
import { useGT, useLocale } from "gt-react-native";
import { use, useMemo, useState, type ReactNode } from "react";
import { View } from "react-native";

import { ProviderInstanceIcon } from "../../components/ProviderIcon";
import { BrailleMeter } from "../../components/brand/BrailleMeter";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { ListSection } from "../../components/ui/ListSection";
import { Menu } from "../../components/ui/Menu";
import { RowPressable } from "../../components/ui/RowPressable";
import { formatPlanRatio, formatUsageCost } from "../../lib/usageAmounts";
import { useFormattingLocale } from "../../i18n/formattingLocale";
import type { LedgerName, UsageLedgerState } from "../../state/usage-ledger";
import {
  ambiguousLedgerModels,
  LEDGER_USAGE_BUCKET,
  ledgerTokenTotal,
} from "../../state/usage-ledger.logic";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { UsageTrace } from "./UsageTrace";
import { ledgerTrace } from "./usageTrace";

export const LEDGER_PAGE = 8;

function Selector<T extends string>({
  title,
  value,
  options,
  onSelect,
}: {
  readonly title: string;
  readonly value: T;
  readonly options: Record<T, string>;
  readonly onSelect: (option: T) => void;
}) {
  const keys = Object.keys(options) as T[];
  return (
    <Menu
      title={title}
      accessibilityLabel={`${title}, ${options[value]}`}
      accessibilityRole="button"
      actions={keys.map((id) => ({ id, title: options[id], state: value === id ? "on" : "off" }))}
      onPressAction={({ nativeEvent }) => {
        const key = keys.find((id) => id === nativeEvent.event);
        if (key) onSelect(key);
      }}
    >
      <View className="min-h-11 flex-row items-center gap-2 rounded-sm bg-grouped-card px-3 py-2">
        <Text className="shrink font-chrome text-chrome text-foreground">{options[value]}</Text>
        <SymbolView name="chevron.down" tintColorClassName="accent-chevron" size={12} />
      </View>
    </Menu>
  );
}

function Figure({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <View accessible className="flex-row flex-wrap items-baseline justify-between gap-x-3">
      <Text className="shrink text-sm text-foreground-muted">{label}</Text>
      <Text className="font-chrome text-chrome tabular-nums text-foreground">{value}</Text>
    </View>
  );
}

function Disclosure(props: {
  readonly name: LedgerName;
  readonly value?: string;
  readonly account?: boolean;
  readonly children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { name, value } = props;
  return (
    <View>
      <RowPressable
        className="min-h-12 flex-row items-center gap-2 px-4 py-3 active:bg-row-hover"
        accessibilityRole="button"
        accessibilityLabel={[name.label, name.detail, value].filter(Boolean).join(", ")}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
      >
        <SymbolView
          name={open ? "chevron.down" : "chevron.right"}
          size={12}
          tintColorClassName="accent-chevron"
        />
        {name.driver || name.model ? (
          <ProviderInstanceIcon
            provider={name.driver}
            displayName={name.label}
            accentColor={name.accentColor}
            model={name.model}
            standsFor={props.account ? "account" : "agent"}
            size={18}
          />
        ) : null}
        <View className="min-w-0 flex-1">
          <Text
            numberOfLines={open ? undefined : 2}
            className="text-sm font-noli-medium text-foreground"
          >
            {name.label}
          </Text>
          {name.detail ? (
            <Text numberOfLines={open ? undefined : 1} className="text-xs text-foreground-muted">
              {name.detail}
            </Text>
          ) : null}
        </View>
        {value ? (
          <Text className="max-w-[45%] text-right font-chrome text-chrome tabular-nums text-foreground">
            {value}
          </Text>
        ) : null}
      </RowPressable>
      {open ? <View className="gap-2 px-4 pb-4">{props.children}</View> : null}
    </View>
  );
}

function costAmount(micros: number | null, partial: boolean, locale: string, unknown: string) {
  if (micros === null) return unknown;
  const amount = formatUsageCost(micros, locale, partial);
  return partial ? `≥${amount}` : amount;
}

function Costs({ summary }: { readonly summary: FleetUsageSummary }) {
  const gt = useGT();
  const locale = useFormattingLocale();
  return summary.costs.map((cost) => (
    <Figure
      key={cost.kind ?? "unknown"}
      label={
        cost.kind === "api_estimate"
          ? gt`API estimate`
          : cost.kind === "subscription_equiv"
            ? gt`Subscription equivalent`
            : gt`Other cost`
      }
      value={costAmount(cost.costMicros, cost.partial, locale, gt`Unknown`)}
    />
  ));
}

function TokenDetails({ summary }: { readonly summary: FleetUsageSummary }) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const count = (n: number | null) => (n === null ? gt`Unknown` : formatCount(n, locale));
  const { tokens, incompleteUsageTurns } = summary;
  return (
    <>
      <Figure label={gt`Processed tokens`} value={count(ledgerTokenTotal(summary))} />
      <Figure label={gt`Uncached input`} value={count(tokens.uncachedInput)} />
      <Figure label={gt`Cached input`} value={count(tokens.cachedInput)} />
      <Figure label={gt`Cache writes`} value={count(tokens.cacheWrite)} />
      <Figure label={gt`Output`} value={count(tokens.output)} />
      <Figure label={gt`Reasoning in output`} value={count(tokens.reasoning)} />
      {incompleteUsageTurns ? (
        <Figure label={gt`Turns with incomplete counts`} value={count(incompleteUsageTurns)} />
      ) : null}
    </>
  );
}

function TurnHistory({
  ledger,
  period,
}: {
  readonly ledger: FleetLedger;
  readonly period: FleetUsagePeriod;
}) {
  const gt = useGT();
  const locale = useLocale();
  const numbers = useFormattingLocale();
  const bucket = LEDGER_USAGE_BUCKET[period];
  const points = useMemo(() => ledgerTrace(ledger, bucket), [ledger, bucket]);
  const values = useMemo(() => points.map((point) => [point.turns]), [points]);
  const dates = new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    ...(bucket === "hour" ? { hour: "numeric" } : {}),
  });
  const { themeVariables } = useAppearancePreferences();
  const { totals } = ledger;
  const tokens = ledgerTokenTotal(totals);
  const label =
    bucket === "week"
      ? gt`Weekly turns (UTC)`
      : bucket === "hour"
        ? gt`Hourly turns (UTC)`
        : gt`Daily turns (UTC)`;
  return (
    <ListSection>
      <View className="gap-3 px-4 pt-4">
        <View className="flex-row flex-wrap items-baseline justify-between gap-x-3">
          <Text className="font-chrome text-chrome text-foreground-muted">{label}</Text>
          <Text className="font-chrome-medium text-2xl tabular-nums text-foreground">
            {formatCount(totals.turns, numbers)}
          </Text>
        </View>
        <UsageTrace
          key={period}
          label={label}
          height={90}
          values={values}
          colors={[themeVariables["--color-instrument-lit"]]}
          date={(i) => dates.format(points[i]!.startMs)}
          describe={(i) => gt`Turns ${{ count: formatCount(points[i]!.turns, numbers) }}`}
        />
        <Costs summary={totals} />
      </View>
      <Disclosure
        name={{ label: gt`Token breakdown` }}
        value={tokens === null ? gt`Unknown` : formatTokens(tokens, numbers)}
      >
        <TokenDetails summary={totals} />
      </Disclosure>
    </ListSection>
  );
}

type Plan = Pick<FleetUsagePlanValue, "monthlyPriceUsd" | "ratio" | "valueMicros" | "partial">;

function planRatio(plan: Plan, locale: string) {
  if (plan.ratio === null) return undefined;
  return formatPlanRatio(plan.ratio, locale, plan.partial);
}

function PlanRow({ name, plan }: { readonly name: LedgerName; readonly plan: Plan }) {
  const gt = useGT();
  const locale = useFormattingLocale();
  return (
    <View className="gap-2 py-2">
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <View className="min-w-0 shrink flex-row items-center gap-2">
          {name.driver ? (
            <ProviderInstanceIcon
              provider={name.driver}
              displayName={name.label}
              accentColor={name.accentColor}
              standsFor="account"
              size={18}
            />
          ) : null}
          <Text className="shrink font-noli-medium text-sm text-foreground">{name.label}</Text>
        </View>
        {plan.ratio === null ? null : (
          <View className="flex-row items-center gap-2">
            <BrailleMeter
              width={84}
              height={12}
              percent={Math.min(plan.ratio, 2) * 50}
              markPercent={50}
            />
            <Text className="font-chrome text-chrome tabular-nums text-foreground">
              {planRatio(plan, locale)}
            </Text>
          </View>
        )}
      </View>
      <Figure
        label={gt`Monthly price`}
        value={
          plan.monthlyPriceUsd === null ? gt`Not set` : formatUsd(plan.monthlyPriceUsd, locale)
        }
      />
      <Figure
        label={gt`Subscription equivalent`}
        value={costAmount(plan.valueMicros, plan.partial, locale, gt`Unknown`)}
      />
    </View>
  );
}

function MoreRows({
  onPress,
  expanded,
}: {
  readonly onPress: () => void;
  readonly expanded: boolean;
}) {
  const gt = useGT();
  return (
    <RowPressable
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      className="min-h-11 justify-center px-4 active:bg-row-hover"
      onPress={onPress}
    >
      <Text className="font-chrome text-chrome text-primary-text">
        {expanded ? gt`Show less` : gt`Show more`}
      </Text>
    </RowPressable>
  );
}

function PlanComparison(props: {
  readonly plans: FleetUsagePlanValues;
  readonly source: string | null;
  readonly accountOf: UsageLedgerState["accountOf"];
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const [all, setAll] = useState(false);
  const { accounts, total } = props.plans;
  const source = props.source;
  if (accounts.length === 0) return null;
  return (
    <ListSection>
      <Disclosure
        name={{ label: gt`Plan value by account` }}
        value={total ? planRatio(total, locale) : undefined}
      >
        <Text className="text-xs text-foreground-muted">{gt`1× is the plan price for this period. Meters stop at 2×.`}</Text>
        {source ? (
          <Text className="text-xs text-foreground-muted">{gt`Prices from ${{ source }} take priority. Other machines fill in missing prices.`}</Text>
        ) : null}
        {total && accounts.length > 1 ? (
          <PlanRow name={{ label: gt`All plans` }} plan={total} />
        ) : null}
        {accounts.slice(0, all ? undefined : LEDGER_PAGE).map((plan) => (
          <PlanRow key={plan.accountId} name={props.accountOf(plan.accountId)} plan={plan} />
        ))}
        {accounts.length > LEDGER_PAGE ? (
          <MoreRows onPress={() => setAll(!all)} expanded={all} />
        ) : null}
      </Disclosure>
    </ListSection>
  );
}

export function UsageLedger(props: {
  readonly state: UsageLedgerState;
  readonly period: FleetUsagePeriod;
  readonly group: FleetUsageGroupBy;
  readonly setPeriod: (period: FleetUsagePeriod) => void;
  readonly setGroup: (group: FleetUsageGroupBy) => void;
  readonly expanded: boolean;
  readonly toggleExpanded: () => void;
  readonly selectedCount: number;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const { ledger, busy, missing, stale, pricingSource, nameOf, accountOf } = props.state;
  const periods: Record<FleetUsagePeriod, string> = {
    "24h": gt`Past 24h`,
    "7d": gt`7 days`,
    "30d": gt`30 days`,
    "90d": gt`90 days`,
    "365d": gt`365 days`,
  };
  const groups: Record<FleetUsageGroupBy, string> = {
    project: gt`Project`,
    model: gt`Model`,
    account: gt`Account`,
    provider: gt`Provider`,
    thread: gt`Thread`,
    machine: gt`Machine`,
  };
  const partial =
    ledger?.totals.costs.some((cost) => cost.partial) ||
    ledger?.planValues?.total?.partial ||
    ledger?.planValues?.accounts.some((plan) => plan.partial);
  const notes = [
    missing.length ? gt`Totals leave out ${{ machines: missing.join(", ") }}.` : null,
    stale.length ? gt`Showing the last known figures for ${{ machines: stale.join(", ") }}.` : null,
    ledger?.totals.incompleteUsageTurns
      ? gt`Turns with incomplete counts: ${{ count: formatCount(ledger.totals.incompleteUsageTurns, locale) }}`
      : null,
    partial ? gt`≥ means at least.` : null,
    props.period === "365d" &&
    (props.group === "thread" || props.group === "provider") &&
    ledger?.groups.some((row) => row.key === null)
      ? gt`Older totals omit threads and providers.`
      : null,
  ].filter(Boolean);
  const rest = ledger?.rest;
  return (
    <>
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <Selector
          title={gt`Ledger period`}
          value={props.period}
          options={periods}
          onSelect={props.setPeriod}
        />
        <Selector
          title={gt`Group by`}
          value={props.group}
          options={groups}
          onSelect={props.setGroup}
        />
      </View>
      {notes.length ? (
        <Text className="text-sm text-foreground-muted">{notes.join(" ")}</Text>
      ) : null}
      {busy ? <AppActivityIndicator /> : null}
      {ledger === null || ledger.totals.turns === 0 ? (
        busy ? null : (
          <Text className="py-8 text-center text-base text-foreground-muted">
            {props.selectedCount === 0
              ? gt`Connect or select a machine to see usage.`
              : ledger === null
                ? gt`No machine could report usage. Check the connection and thread access.`
                : gt`No turns recorded in this period.`}
          </Text>
        )
      ) : (
        <>
          <TurnHistory ledger={ledger} period={props.period} />
          {ledger.planValues ? (
            <PlanComparison
              plans={ledger.planValues}
              source={props.selectedCount > 1 ? pricingSource : null}
              accountOf={accountOf}
            />
          ) : null}
          <ListSection
            title={groups[props.group]}
            trailing={
              <Text className="px-4 font-chrome text-chrome text-foreground-muted">{gt`Turns`}</Text>
            }
          >
            {ledger.groups.slice(0, props.expanded ? undefined : LEDGER_PAGE).map((row) => (
              <Disclosure
                key={JSON.stringify(row.key)}
                name={row.key === null ? { label: gt`Not recorded` } : nameOf(row)}
                account={props.group === "account" || props.group === "provider"}
                value={formatCount(row.turns, locale)}
              >
                <Costs summary={row} />
                <TokenDetails summary={row} />
              </Disclosure>
            ))}
            {ledger.groups.length > LEDGER_PAGE ? (
              <MoreRows expanded={props.expanded} onPress={props.toggleExpanded} />
            ) : null}
            {rest ? (
              <Disclosure
                name={{ label: gt`${{ count: formatCount(rest.groups, locale) }} more groups` }}
                value={formatCount(rest.turns, locale)}
              >
                <Costs summary={rest} />
                <TokenDetails summary={rest} />
              </Disclosure>
            ) : null}
          </ListSection>
        </>
      )}
    </>
  );
}

/** Judge calls leave no provider transcript and never contribute to its cost or token total. */
export function UsageJudge({
  environments,
}: {
  readonly environments: readonly EnvironmentUsageStatus[];
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const configs = useAtomValueWhileVisible(
    environmentServerConfigsAtom,
    use(NativeWorkspaceTabActivityContext)?.active ?? true,
  );
  const [all, setAll] = useState(false);
  const rows = judgeRows(
    environments,
    new Map([...configs].map(([id, config]) => [id, config.providers])),
  );
  if (!rows.length) return null;
  const count = (value: number) => formatCount(value, locale);
  const duplicates = ambiguousLedgerModels(rows.map((row) => row.model));
  return (
    <ListSection
      title={gt({ context: "usage section for judge calls" })`Judge`}
      trailing={
        <Text className="px-4 font-chrome text-chrome text-foreground-muted">{gt`Calls`}</Text>
      }
    >
      {rows.slice(0, all ? undefined : LEDGER_PAGE).map((row) => (
        <Disclosure
          key={row.key}
          name={{
            label: row.model ? formatModelSlugName(row.model) : (row.account ?? gt`No source`),
            model: row.model ?? undefined,
            driver: row.driver ?? undefined,
            detail: row.model
              ? [row.account, duplicates.has(row.model) ? row.model : null]
                  .filter(Boolean)
                  .join(" · ") || undefined
              : undefined,
          }}
          account={!row.model}
          value={count(row.calls)}
        >
          <Figure label={gt`Answered`} value={count(row.answered)} />
          <Figure label={gt`Late`} value={count(row.late)} />
          <Figure label={gt`Failed`} value={count(row.failed)} />
          <Figure
            label={gt`Average wait`}
            value={gt`${{ seconds: new Intl.NumberFormat(formatLocale(locale), { maximumFractionDigits: row.averageLatencyMs < 10000 ? 1 : 0 }).format(row.averageLatencyMs / 1000) }} s`}
          />
          <Figure
            label={gt`Tokens`}
            value={
              row.tokens === null
                ? gt`Unknown`
                : (row.callsWithTokens < row.calls ? "≥" : "") + count(row.tokens)
            }
          />
        </Disclosure>
      ))}
      {rows.length > LEDGER_PAGE ? <MoreRows expanded={all} onPress={() => setAll(!all)} /> : null}
    </ListSection>
  );
}
