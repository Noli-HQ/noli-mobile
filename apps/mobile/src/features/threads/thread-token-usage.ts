import {
  deriveLatestContextWindowSnapshot,
  keptProviderTurns,
  latestProviderTurnTokenUsage,
} from "@noli/client-runtime/state/context-window";
import type { ThreadStructure } from "@noli/client-runtime/state/models";
import { deriveThreadStatsDisplay } from "@noli/client-runtime/state/thread-stats";
import type { ThreadId } from "@noli/contracts/baseSchemas";
import type { ScopedThreadRef } from "@noli/contracts/environment";
import type { ThreadStats } from "@noli/contracts/threadStats";
import { formatLocale } from "@noli/shared/usageFormat";
import * as DateTime from "effect/DateTime";

/** Context describes the active conversation. A page of visible turns is never a thread total. */
export function threadTokenUsage(projection: ThreadStructure) {
  const activeId = projection.thread.activeProviderThreadId;
  const provider = projection.providerThreads.find((thread) => thread.id === activeId);
  // While the new provider is loading, never show the retired provider's window.
  if (activeId !== null && !provider) return null;
  const live = latestProviderTurnTokenUsage(keptProviderTurns(projection), projection, provider);
  const snapshot = deriveLatestContextWindowSnapshot(projection.visibleTurnItems, live, provider);
  if (!snapshot) return null;
  const max = snapshot.maxTokens && snapshot.maxTokens > 0 ? snapshot.maxTokens : null;
  const threshold = snapshot.autoCompactThreshold ?? null;
  return {
    ...snapshot,
    maxTokens: max,
    remainingTokens: max === null ? null : snapshot.remainingTokens,
    markPercent:
      max !== null && threshold !== null && threshold > 0 && threshold < max
        ? (threshold / max) * 100
        : null,
    // A compaction snapshot uses this field for the *old window size*, not tokens processed.
    totalProcessedTokens:
      !live &&
      provider?.contextUsage &&
      snapshot.updatedAt === DateTime.formatIso(provider.updatedAt)
        ? snapshot.totalProcessedTokens
        : null,
  };
}

export function threadStatsRequest(
  target: ScopedThreadRef,
  canRead: boolean,
  advertised: boolean | undefined,
) {
  return canRead && advertised === true
    ? { environmentId: target.environmentId, input: { threadId: target.threadId } }
    : null;
}

/** A provider that reported unpriced turns is different from one that has no turns yet. */
export function threadStatsReading(threadId: ThreadId, stats: ThreadStats | null) {
  const match = stats?.threadId === threadId ? stats : null;
  const display = deriveThreadStatsDisplay(match);
  const cost = match?.cost;
  return {
    ...display,
    unpriced:
      display.cost === null &&
      cost !== undefined &&
      (cost.settled.length > 0 || cost.provisional.length > 0 || cost.unaccountedTurns > 0),
    settling: (cost?.provisional.length ?? 0) > 0,
    mismatch: stats !== null && !match,
  };
}

export function formatThreadOutputRate(rate: number, locale: string): string {
  return rate.toLocaleString(
    formatLocale(locale),
    rate < 0.1 ? { maximumSignificantDigits: 2 } : { maximumFractionDigits: rate < 10 ? 1 : 0 },
  );
}
