import { formatUsageCost } from "../../lib/usageAmounts";
import { useAtomValue } from "@effect/atom-react";
import type { ThreadCostAmount, ThreadStatsDisplay } from "@noli/client-runtime/state/thread-stats";
import type { ScopedThreadRef } from "@noli/contracts/environment";
import { formatCount, formatLocale } from "@noli/shared/usageFormat";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";

import { BrailleMeter } from "../../components/brand/BrailleMeter";
import { AppText as Text } from "../../components/ui/AppText";
import { ListSection } from "../../components/ui/ListSection";
import { Sheet } from "../../components/ui/Sheet";
import { SheetScrollView } from "../../components/ui/SheetScrollView";
import { useFormattingLocale } from "../../i18n/formattingLocale";
import { environmentThreadDetails } from "../../state/threads";
import { useQuietThreadStructure } from "../../state/use-thread-detail";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { useThreadStats } from "./thread-stats";
import { formatThreadOutputRate, threadTokenUsage } from "./thread-token-usage";

function Reading({ label, value }: { readonly label: string; readonly value: string | null }) {
  if (value === null) return null;
  return (
    <View accessible className="flex-row flex-wrap items-baseline justify-between gap-x-3">
      <Text className="shrink font-chrome text-chrome text-foreground-muted">{label}</Text>
      <Text className="shrink font-chrome-medium text-chrome text-foreground tabular-nums">
        {value}
      </Text>
    </View>
  );
}

function ContextWindow({
  usage,
}: {
  readonly usage: NonNullable<ReturnType<typeof threadTokenUsage>>;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const { themeVariables } = useAppearancePreferences();
  const [width, setWidth] = useState(0);
  const percent = usage.usedPercentage;
  const count = (value: number | null | undefined) =>
    value == null ? null : formatCount(value, locale);
  const used = formatCount(usage.usedTokens, locale);
  return (
    <ListSection title={gt`Context window`}>
      <View className="gap-2 px-4 py-3">
        <Reading
          label={percent === null ? gt`Used` : gt`${{ used: Math.round(percent) }}% used`}
          value={
            usage.maxTokens === null
              ? used
              : gt`${{ used }} of ${{ max: formatCount(usage.maxTokens, locale) }} tokens`
          }
        />
        {percent === null ? null : (
          <View className="h-3" onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
            {width > 0 ? (
              <BrailleMeter
                width={width}
                height={12}
                percent={percent}
                markPercent={usage.markPercent}
                color={
                  percent >= 90
                    ? themeVariables["--color-instrument-hot"]
                    : percent >= 80
                      ? themeVariables["--color-instrument-warn"]
                      : themeVariables["--color-instrument-lit"]
                }
              />
            ) : null}
          </View>
        )}
        <Reading label={gt`Remaining`} value={count(usage.remainingTokens)} />
        <Reading label={gt`Auto-compact at`} value={count(usage.autoCompactThreshold)} />
        <Reading label={gt`Input`} value={count(usage.inputTokens)} />
        <Reading label={gt`Cached input`} value={count(usage.cachedInputTokens)} />
        <Reading label={gt`Output`} value={count(usage.outputTokens)} />
        <Reading label={gt`Reasoning`} value={count(usage.reasoningOutputTokens)} />
        <Reading label={gt`Total processed`} value={count(usage.totalProcessedTokens)} />
      </View>
    </ListSection>
  );
}

function ThreadCost({ cost }: { readonly cost: NonNullable<ThreadStatsDisplay["cost"]> }) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const amount = (value: ThreadCostAmount | null) => {
    if (!value) return null;
    if (value.micros === null) return gt`Unpriced`;
    const price = formatUsageCost(value.micros, locale, value.partial);
    return value.partial ? gt`At least ${{ amount: price }}` : price;
  };
  const since =
    cost.historyFromMs === null
      ? null
      : new Date(cost.historyFromMs).toLocaleDateString(formatLocale(locale), {
          dateStyle: "medium",
        });
  return (
    <ListSection title={gt`Estimated cost at API prices`}>
      <View className="gap-2 px-4 py-3">
        <Reading
          label={since === null ? gt`Thread total` : gt`Since ${{ date: since }}`}
          value={amount({ micros: cost.total.micros, partial: cost.workPartial })}
        />
        <Reading label={gt`Paid per token (API)`} value={amount(cost.apiEstimate)} />
        <Reading label={gt`Subscription value`} value={amount(cost.subscriptionValue)} />
        <Reading label={gt`Unknown account`} value={amount(cost.unclassified)} />
        {cost.settling ? (
          <Text textRole="footnote" className="text-foreground-muted">
            {cost.provisionalMicros === null
              ? gt`Some turns are still settling, and the cost may change`
              : gt`${{ amount: formatUsageCost(cost.provisionalMicros, locale, false) }} is from turns still settling, and may change`}
          </Text>
        ) : null}
        {cost.pricePartial ? (
          <Text
            textRole="footnote"
            className="text-foreground-muted"
          >{gt`Some work is unpriced or partly counted, so the true cost may be higher`}</Text>
        ) : null}
        {cost.unaccountedTurns > 0 ? (
          <Reading label={gt`Uncounted turns`} value={formatCount(cost.unaccountedTurns, locale)} />
        ) : null}
        {cost.lateUsageTurns > 0 ? (
          <Reading
            label={gt`Usage reported after settlement`}
            value={formatCount(cost.lateUsageTurns, locale)}
          />
        ) : null}
      </View>
    </ListSection>
  );
}

export function ThreadTokenUsageSheet(props: {
  readonly target: ScopedThreadRef;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const thread = useQuietThreadStructure(props.target);
  const status = useAtomValue(environmentThreadDetails.statusAtom(props.target));
  const usage = thread ? threadTokenUsage(thread.projection) : null;
  const stats = useThreadStats(props.target);
  const empty = !usage && !stats.cost && stats.tokensPerSecond === null && !stats.unpriced;
  return (
    <Sheet title={gt`Token usage`} onClose={props.onClose}>
      <SheetScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 12, gap: 20 }}>
        {usage ? <ContextWindow usage={usage} /> : null}
        {stats.tokensPerSecond !== null || stats.unpriced ? (
          <View className="gap-2 px-4">
            {stats.tokensPerSecond !== null ? (
              <Reading
                label={gt`Latest output speed`}
                value={gt`${{ rate: formatThreadOutputRate(stats.tokensPerSecond, locale) }} tok/s`}
              />
            ) : null}
            {stats.unpriced ? <Reading label={gt`Thread cost`} value={gt`Unpriced`} /> : null}
            {stats.unpriced && stats.settling ? (
              <Text textRole="footnote" className="text-foreground-muted">
                {gt`Some turns are still settling, and the cost may change`}
              </Text>
            ) : null}
          </View>
        ) : null}
        {stats.cost ? <ThreadCost cost={stats.cost} /> : null}
        {stats.offline || stats.failed || empty ? (
          <Text textRole="body" className="text-foreground-muted">
            {stats.offline
              ? gt`Offline`
              : stats.failed
                ? gt`Could not load thread statistics.`
                : stats.pending || status === "empty" || status === "synchronizing"
                  ? gt`Loading…`
                  : gt`No token usage reported yet.`}
          </Text>
        ) : null}
      </SheetScrollView>
    </Sheet>
  );
}
