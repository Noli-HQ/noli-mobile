import { formatLocale, formatUsd } from "@noli/shared/usageFormat";

export function formatUsageCost(micros: number, locale: string, lowerBound: boolean): string {
  // Hermes can ignore Intl roundingMode. Truncate in integer micros before formatting a bound.
  if (micros > 0 && micros < 10_000) {
    return (micros / 1_000_000).toLocaleString(formatLocale(locale), {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 6,
    });
  }
  return formatUsd(lowerBound ? Math.floor(micros / 10_000) / 100 : micros / 1_000_000, locale);
}

/** Never round a partial comparison up. Keep a small positive reading distinct from zero. */
export function formatPlanRatio(ratio: number, locale: string, partial: boolean) {
  const digits = ratio > 0 && ratio < 0.01 ? Math.min(12, Math.ceil(-Math.log10(ratio)) + 1) : 2;
  const scale = 10 ** digits;
  const value = new Intl.NumberFormat(formatLocale(locale), {
    minimumFractionDigits: 1,
    maximumFractionDigits: digits,
  }).format(partial ? Math.floor(ratio * scale) / scale : ratio);
  return `${partial ? "≥" : ""}${value}×`;
}
