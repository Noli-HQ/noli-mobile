import type { ThreadStructure } from "@noli/client-runtime/state/models";
import {
  EnvironmentId,
  NodeId,
  ProviderThreadId,
  ProviderTurnId,
  RunAttemptId,
  RunId,
  ThreadId,
} from "@noli/contracts/baseSchemas";
import type { OrchestrationV2ProviderTurnTokenUsage } from "@noli/contracts/orchestrationV2";
import type { ThreadStats } from "@noli/contracts/threadStats";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";
import {
  v2MessageRow,
  v2Now,
  v2Projection,
  v2ThreadId,
} from "../../../../../packages/client-runtime/src/state/orchestrationV2TestFixtures";

import {
  formatThreadOutputRate,
  threadStatsReading,
  threadStatsRequest,
  threadTokenUsage,
} from "./thread-token-usage";

const active = ProviderThreadId.make("active");
const retired = ProviderThreadId.make("retired");
const provider = {
  id: active,
  updatedAt: v2Now,
  contextUsage: null,
} as ThreadStructure["providerThreads"][number];
const projection = {
  ...v2Projection,
  thread: { ...v2Projection.thread, activeProviderThreadId: active },
  providerThreads: [provider],
};
const report = {
  usedTokens: 100,
  maxTokens: 200,
  inputTokens: 90,
  cachedInputTokens: 60,
  outputTokens: 10,
  reasoningOutputTokens: 0,
  autoCompactThreshold: 180,
  updatedAt: DateTime.formatIso(v2Now),
};
const later = "2026-06-20T01:00:00.000Z";

function turn(
  tokenUsage: OrchestrationV2ProviderTurnTokenUsage,
): ThreadStructure["providerTurns"][number] {
  return {
    id: ProviderTurnId.make("turn"),
    providerThreadId: active,
    nodeId: NodeId.make("node"),
    runAttemptId: null,
    nativeTurnRef: null,
    ordinal: 1,
    status: "completed",
    startedAt: v2Now,
    completedAt: v2Now,
    tokenUsage,
  };
}

describe("thread token usage", () => {
  it("uses the active provider's latest report and ignores turns dropped by rewind", () => {
    const id = RunId.make("rewound");
    const runAttemptId = RunAttemptId.make("discarded");
    const newer = turn({ usedTokens: 123, updatedAt: later });
    expect(
      threadTokenUsage({
        ...projection,
        runs: [{ id, status: "rolled_back" } as ThreadStructure["runs"][number]],
        attempts: [{ id: runAttemptId, runId: id } as ThreadStructure["attempts"][number]],
        providerTurns: [
          turn(report),
          { ...newer, providerThreadId: retired },
          { ...newer, runAttemptId },
        ],
      }),
    ).toMatchObject({
      ...report,
      remainingTokens: 100,
      usedPercentage: 50,
      markPercent: 90,
      totalProcessedTokens: null,
    });
  });

  it("does not attribute the old provider's context to one that hasn't loaded", () => {
    expect(
      threadTokenUsage({
        ...projection,
        providerThreads: [],
        providerTurns: [{ ...turn(report), providerThreadId: retired }],
      }),
    ).toBeNull();
    expect(threadTokenUsage(v2Projection)).toBeNull();
  });

  it("distinguishes a known zero from unknown capacity", () => {
    expect(
      threadTokenUsage({
        ...projection,
        providerTurns: [turn({ usedTokens: 0, maxTokens: 0, updatedAt: later })],
      }),
    ).toMatchObject({
      usedTokens: 0,
      maxTokens: null,
      remainingTokens: null,
      usedPercentage: null,
      markPercent: null,
      inputTokens: null,
    });
  });

  it("uses provider totals when reported, never the pre-compaction window", () => {
    const recorded = {
      ...projection,
      providerThreads: [{ ...provider, contextUsage: { ...report, totalProcessedTokens: 18_712 } }],
    };
    expect(threadTokenUsage(recorded)?.totalProcessedTokens).toBe(18_712);
    const row = v2MessageRow("compacted", 1);
    expect(
      threadTokenUsage({
        ...recorded,
        visibleTurnItems: [
          {
            ...row,
            item: {
              ...row.item,
              type: "compaction",
              driver: null,
              providerThreadId: active,
              beforeTokenCount: 122,
              afterTokenCount: 12,
              completedAt: DateTime.makeUnsafe(later),
            },
          },
        ],
      }),
    ).toMatchObject({
      usedTokens: 12,
      maxTokens: 200,
      totalProcessedTokens: null,
      inputTokens: null,
      markPercent: null,
    });
  });
});

const stats: ThreadStats = {
  threadId: v2ThreadId,
  revision: 1,
  throughput: { outputTokens: 120, durationMs: 3_000, model: "m", observedAt: later },
  cost: {
    settled: [],
    provisional: [],
    unaccountedTurns: 0,
    historyFromMs: null,
    lateUsageTurns: 0,
  },
};

describe("thread statistics", () => {
  it("requests the exact thread only with read scope and an advertised capability", () => {
    const target = { environmentId: EnvironmentId.make("phone"), threadId: v2ThreadId };
    expect(threadStatsRequest(target, false, true)).toBeNull();
    expect(threadStatsRequest(target, true, undefined)).toBeNull();
    expect(threadStatsRequest(target, true, false)).toBeNull();
    expect(threadStatsRequest(target, true, true)).toEqual({
      environmentId: target.environmentId,
      input: { threadId: v2ThreadId },
    });
    expect(threadStatsReading(ThreadId.make("other"), stats)).toMatchObject({
      mismatch: true,
      cost: null,
      tokensPerSecond: null,
    });
  });

  it("keeps an unpriced turn distinct from absent, zero, and partly settled costs", () => {
    const unpriced = { kind: null, turns: 1, costMicros: null, partial: false };
    const api = { kind: "api_estimate", turns: 1, costMicros: 0, partial: false } as const;
    expect(threadStatsReading(v2ThreadId, stats)).toMatchObject({
      cost: null,
      unpriced: false,
      tokensPerSecond: 40,
    });
    expect(
      threadStatsReading(v2ThreadId, {
        ...stats,
        cost: { ...stats.cost, provisional: [unpriced] },
      }),
    ).toMatchObject({ cost: null, unpriced: true, settling: true });
    expect(
      threadStatsReading(v2ThreadId, { ...stats, cost: { ...stats.cost, settled: [api] } }),
    ).toMatchObject({ cost: { total: { micros: 0, partial: false } }, unpriced: false });
    expect(
      threadStatsReading(v2ThreadId, {
        ...stats,
        cost: {
          ...stats.cost,
          settled: [{ ...api, costMicros: 50_000 }, unpriced],
          provisional: [{ ...api, kind: "subscription_equiv", costMicros: 20_000 }],
          historyFromMs: 1_000,
          unaccountedTurns: 1,
        },
      }),
    ).toMatchObject({
      cost: {
        total: { micros: 70_000, partial: true },
        apiEstimate: { micros: 50_000 },
        subscriptionValue: { micros: 20_000 },
        unclassified: { micros: null },
        provisionalMicros: 20_000,
        settling: true,
        historyFromMs: 1_000,
        unaccountedTurns: 1,
      },
    });
  });

  it("preserves tiny output rates and localizes decimals", () => {
    expect(formatThreadOutputRate(0.0061, "en")).toBe("0.0061");
    expect(formatThreadOutputRate(4.537, "de")).toBe("4,5");
  });
});
