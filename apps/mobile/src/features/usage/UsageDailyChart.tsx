import { useGT, useLocale } from "gt-react-native";
import { useMemo } from "react";
import { formatCount, formatUsd } from "@noli/shared/usageFormat";
import type { DailyTotals } from "@noli/shared/usageMerge";

import { useFormattingLocale } from "../../i18n/formattingLocale";
import { usageAxisDayLabel, usageAxisHourLabel } from "./usageAxisLabels";
import { buildChartDays, type UsageChartMetric } from "./usageChartData";
import { PROVIDER_LABEL, PROVIDER_ORDER, useProviderColors } from "./usageProviders";
import { UsageTrace } from "./UsageTrace";

export function UsageDailyChart(props: {
  readonly days: readonly string[];
  readonly daily: readonly DailyTotals[];
  readonly metric: UsageChartMetric;
  readonly height: number;
  readonly hourZone?: string | undefined;
}) {
  const gt = useGT();
  const locale = useLocale();
  const formatLocale = useFormattingLocale();
  const colors = useProviderColors();
  const { days, daily, metric, hourZone } = props;
  const chartDays = useMemo(() => buildChartDays(days, daily, metric), [days, daily, metric]);
  const values = useMemo(
    () => chartDays.map((day) => day.values.map((entry) => entry.value)),
    [chartDays],
  );
  const format = (n: number) =>
    metric === "cost" ? formatUsd(n, formatLocale) : formatCount(n, formatLocale);
  return (
    <UsageTrace
      key={JSON.stringify([days[0], days.length, metric])}
      label={metric === "cost" ? gt`API estimate` : gt`Processed tokens`}
      height={props.height}
      values={values}
      colors={PROVIDER_ORDER.map((provider) => colors[provider])}
      date={(i) =>
        hourZone === undefined
          ? usageAxisDayLabel(days[i]!, locale)
          : usageAxisHourLabel(days[i]!, locale, hourZone)
      }
      describe={(i) => {
        const day = chartDays[i]!;
        const parts = day.values.filter((entry) => entry.value > 0);
        return [
          format(day.total),
          ...parts.map((entry) => `${PROVIDER_LABEL[entry.provider]} ${format(entry.value)}`),
        ].join(", ");
      }}
    />
  );
}
