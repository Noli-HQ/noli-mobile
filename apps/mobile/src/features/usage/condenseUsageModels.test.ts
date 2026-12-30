import type { EnvironmentId } from "@noli/contracts/baseSchemas";
import {
  USAGE_CONTRACT_VERSION,
  USAGE_MERGE_COMPATIBLE_SINCE,
  type UsageBucket,
  type UsageDay,
  type UsageProviderKind,
  type UsageSummary,
} from "@noli/contracts/usage";
import { withModelLabels } from "@noli/shared/model";
import {
  isModelCostUnknown,
  mergeUsage,
  type EnvironmentUsage,
  type MergedUsage,
  type ModelTotals,
} from "@noli/shared/usageMerge";
import { describe, expect, it } from "vite-plus/test";

import { providerMark } from "../../lib/providerIdentity";
import { agentMarks } from "../../lib/providerMarks";
import { condenseMergedUsageModels, normalizeAntigravityUsageModel } from "./condenseUsageModels";

function bucket(overrides: Partial<UsageBucket> = {}): UsageBucket {
  return {
    day: "2026-08-07" as UsageDay,
    provider: "antigravity",
    model: "gemini-4-neon-h",
    totals: {
      uncachedInputTokens: 100,
      cachedInputTokens: 1000,
      cacheCreationTokens: 10,
      outputTokens: 50,
      reasoningTokens: 20,
    },
    costUsd: 10,
    cacheSavingsUsd: 2,
    costSource: "modelPriced",
    records: 5,
    unpricedRecords: 0,
    sessions: 1,
    ...overrides,
  };
}

function summary(
  buckets: readonly UsageBucket[],
  sources: readonly {
    provider: UsageProviderKind;
    hostId: string;
    homePath: string;
    status?: "ok" | "partial" | "failed" | "missing";
    distinctSessions?: number;
  }[],
  overrides: Partial<UsageSummary> = {},
): UsageSummary {
  return {
    contractVersion: USAGE_CONTRACT_VERSION,
    readAt: "2026-08-07T00:00:00.000Z",
    timeZone: "UTC",
    sinceDay: "2026-08-01" as UsageDay,
    untilDay: "2026-08-31" as UsageDay,
    buckets,
    sources: sources.map((source) => ({
      fingerprint: {
        hostId: source.hostId,
        provider: source.provider,
        resolvedHomePath: source.homePath,
        volumeId: `vol-${source.hostId}`,
      },
      status: source.status ?? "ok",
      scannedFiles: 1,
      skippedFiles: 0,
      malformedRecords: 0,
      distinctSessions: source.distinctSessions ?? 1,
      message: null,
    })),
    pricing: { status: "fresh", source: "litellm", fetchedAt: null, knownModels: 10 },
    scanDurationMs: 1,
    ...overrides,
  };
}

function environment(id: string, usageSummary: UsageSummary): EnvironmentUsage {
  return { environmentId: id as EnvironmentId, label: id, summary: usageSummary };
}

function modelTotals(overrides: Partial<ModelTotals> = {}): ModelTotals {
  return {
    model: "gemini-4-neon-h",
    provider: "antigravity",
    costUsd: 10,
    totalTokens: 1180,
    tokens: {
      uncachedInputTokens: 100,
      cachedInputTokens: 1000,
      cacheCreationTokens: 10,
      outputTokens: 50,
      reasoningTokens: 20,
    },
    records: 5,
    unpricedRecords: 0,
    unpricedTokens: 0,
    costShare: 1,
    tokenShare: 1,
    ...overrides,
  };
}

function mergedUsage(
  models: readonly ModelTotals[],
  overrides: Partial<MergedUsage> = {},
): MergedUsage {
  const costUsd = overrides.costUsd ?? models.reduce((sum, entry) => sum + entry.costUsd, 0);
  const totalTokens =
    overrides.totalTokens ?? models.reduce((sum, entry) => sum + entry.totalTokens, 0);
  return {
    costUsd,
    uncachedInputTokens: models.reduce((sum, entry) => sum + entry.tokens.uncachedInputTokens, 0),
    cachedInputTokens: models.reduce((sum, entry) => sum + entry.tokens.cachedInputTokens, 0),
    cacheCreationTokens: models.reduce((sum, entry) => sum + entry.tokens.cacheCreationTokens, 0),
    outputTokens: models.reduce((sum, entry) => sum + entry.tokens.outputTokens, 0),
    reasoningTokens: models.reduce((sum, entry) => sum + entry.tokens.reasoningTokens, 0),
    totalTokens,
    records: models.reduce((sum, entry) => sum + entry.records, 0),
    sessions: 1,
    providers: [],
    models,
    daily: [],
    hourly: [],
    costQuality: {
      providerReportedShare: 0,
      modelPricedShare: 1,
      unpricedShare: 0,
      cacheSavingsUsd: 0,
    },
    categoryCost: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, unsplit: costUsd },
    speedCost: { standard: costUsd, fast: 0, ultrafast: 0, premium: 0 },
    duplicateSources: [],
    contributingEnvironments: [],
    contractMismatches: [],
    ...overrides,
  };
}

describe("normalizeAntigravityUsageModel", () => {
  const cases: readonly (readonly [string, string])[] = [
    // Effort & routing suffixes on Gemini 4 Neon
    ["gemini-4-neon-extra-low", "gemini-4-neon"],
    ["gemini-4-neon-low", "gemini-4-neon"],
    ["gemini-4-neon-medium", "gemini-4-neon"],
    ["gemini-4-neon-high", "gemini-4-neon"],
    ["gemini-4-neon-xhigh", "gemini-4-neon"],
    ["gemini-4-neon-extra-high", "gemini-4-neon"],
    ["gemini-4-neon-tiered", "gemini-4-neon"],
    ["gemini-4-neon-control", "gemini-4-neon"],
    ["gemini-4-neon-thinking", "gemini-4-neon"],
    ["gemini-4-neon-agent", "gemini-4-neon"],
    ["gemini-4-neon-orchestrator", "gemini-4-neon"],
    ["gemini-4-neon-trial", "gemini-4-neon"],
    ["gemini-4-neon-n", "gemini-4-neon"],
    ["gemini-4-neon-r", "gemini-4-neon"],
    ["gemini-4-neon-h", "gemini-4-neon"],
    ["gemini-4-neon-b", "gemini-4-neon"],
    ["gemini-4-neon-h-control", "gemini-4-neon"],
    ["GEMINI-4-NEON-HIGH", "gemini-4-neon"],

    // Exact aliases + suffixed aliases
    ["gemini-pro-orchestrator-neon", "gemini-4-neon"],
    ["gemini-pro-orchestrator-neon-h", "gemini-4-neon"],
    ["gemini-pro-orchestrator-neon-high", "gemini-4-neon"],
    ["gemini-pro-orchestrator-argon", "gemini-4-argon"],
    ["gemini-pro-orchestrator-g1-pro", "gemini-4-argon"],
    ["gemini-pro-orchestrator-g1-pro-high", "gemini-4-argon"],
    ["gemini-pro-orchestrator", "gemini-4-carbon"],
    ["gemini-pro-orchestrator-high", "gemini-4-carbon"],
    [`gemini-pro-orchestrator${"-high".repeat(10)}`, "gemini-4-carbon"],
    ["gemini-4-hydrogen-orchestrator", "gemini-4-hydrogen"],

    // Gemini 3 Flash & Agent families
    ["gemini-3-flash-agent", "gemini-3.5-flash"],
    ["gemini-3-flash-agent-a", "gemini-3.5-flash"],
    ["gemini-3-flash-agent-b", "gemini-3.5-flash"],
    ["gemini-3-flash-agent-b-high", "gemini-3.5-flash"],
    ["gemini-3-flash-a", "gemini-3.5-flash"],
    ["gemini-3-flash-b", "gemini-3.5-flash"],
    ["gemini-3-flash-b-h", "gemini-3.5-flash"],
    ["gemini-3-flash", "gemini-3-flash-preview"],
    ["gemini-3-flash-high", "gemini-3-flash-preview"],
    ["gemini-3-flash-h", "gemini-3-flash-preview"],
    ["gemini-3-flash-preview", "gemini-3-flash-preview"],
    ["gemini-3-flash-preview-high", "gemini-3-flash-preview"],
    ["gemini-3-flash-preview-b", "gemini-3-flash-preview"],

    // Safety alias
    ["gemini-3.7-flash-safety-le", "gemini-3.7-flash"],
    ["gemini-3.7-flash-safety-le-h", "gemini-3.7-flash"],
    ["gemini-3.7-flash-safety-le-high", "gemini-3.7-flash"],

    // Antigravity-hosted Claude & GPT variants
    ["claude-opus-5-5-high", "claude-opus-5-5"],
    ["claude-opus-5-5-medium", "claude-opus-5-5"],
    ["claude-opus-5-5-xhigh", "claude-opus-5-5"],
    ["claude-opus-5-5-extra-high", "claude-opus-5-5"],
    ["claude-opus-5-5-thinking", "claude-opus-5-5"],
    ["claude-opus-5-5-thinking-high", "claude-opus-5-5"],
    ["gpt-oss-120b-medium", "gpt-oss-120b"],

    // Non-Gemini / edge-case / prototype-safety preservation
    ["glm-4.7-h", "glm-4.7-h"],
    ["gemini-2.5-flash-lite", "gemini-2.5-flash-lite"],
    ["gemini-3.1-flash-lite", "gemini-3.1-flash-lite"],
    ["gemini-3.1-flash-image", "gemini-3.1-flash-image"],
    ["antigravity-unknown", "antigravity-unknown"],
    ["gemini--h", "gemini--h"],
    ["gemini-h", "gemini-h"],
    ["-high", "-high"],
    ["", ""],
    ["   ", ""],
    ["constructor", "constructor"],
    ["toString", "toString"],
    ["__proto__", "__proto__"],
    ["MyCustomAlias", "MyCustomAlias"],
    ["  Claude Opus Custom  ", "Claude Opus Custom"],
  ];

  it.each(cases)("normalizes %s -> %s and is idempotent", (input, expected) => {
    const once = normalizeAntigravityUsageModel(input);
    expect(once).toBe(expected);
    expect(normalizeAntigravityUsageModel(once)).toBe(expected);
  });
});

describe("condenseMergedUsageModels", () => {
  it("returns input by reference when empty, without antigravity, or already canonical", () => {
    const empty = mergedUsage([]);
    expect(condenseMergedUsageModels(empty)).toBe(empty);

    const claudeOnly = mergedUsage([
      modelTotals({ provider: "claude", model: "claude-opus-5-5-high" }),
    ]);
    expect(condenseMergedUsageModels(claudeOnly)).toBe(claudeOnly);

    const canonical = mergedUsage([
      modelTotals({ provider: "antigravity", model: "gemini-4-neon" }),
    ]);
    expect(condenseMergedUsageModels(canonical)).toBe(canonical);
  });

  it("keeps provider attribution isolated between Antigravity Claude and Claude Code", () => {
    const input = mergedUsage([
      modelTotals({
        provider: "antigravity",
        model: "claude-opus-5-5-high",
        costUsd: 6,
        totalTokens: 600,
        records: 2,
      }),
      modelTotals({
        provider: "antigravity",
        model: "claude-opus-5-5-thinking",
        costUsd: 4,
        totalTokens: 400,
        records: 1,
      }),
      modelTotals({
        provider: "claude",
        model: "claude-opus-5-5",
        costUsd: 8,
        totalTokens: 800,
        records: 3,
      }),
      modelTotals({
        provider: "claude",
        model: "claude-opus-5-5-high",
        costUsd: 2,
        totalTokens: 200,
        records: 1,
      }),
    ]);

    const condensed = condenseMergedUsageModels(input);
    expect(condensed.models.map((entry) => `${entry.provider}:${entry.model}`)).toEqual([
      "antigravity:claude-opus-5-5",
      "claude:claude-opus-5-5",
      "claude:claude-opus-5-5-high",
    ]);
    expect(condensed.models[0]).toMatchObject({
      provider: "antigravity",
      model: "claude-opus-5-5",
      costUsd: 10,
      totalTokens: 1000,
      records: 3,
      costShare: 0.5,
      tokenShare: 0.5,
    });

    // Antigravity Claude keeps the Antigravity PNG icon (providerMark returns undefined)
    // while Claude Code uses the Claude Code agent mark; both render the same display label.
    expect(
      providerMark({ provider: "antigravity", model: "claude-opus-5-5", standsFor: "agent" }),
    ).toBeUndefined();
    expect(
      providerMark({ provider: "claudeAgent", model: "claude-opus-5-5", standsFor: "agent" }),
    ).toBe(agentMarks.claudeAgent);
    const labels = withModelLabels([
      { name: "claude-opus-5-5", subProvider: "antigravity", isCustom: false },
      { name: "claude-opus-5-5", subProvider: "claude", isCustom: false },
    ]);
    expect(labels.map((item) => item.name)).toEqual(["Claude Opus 5.5", "Claude Opus 5.5"]);
  });

  it("aggregates every numeric field, preserves immutability, handles unpriced states and zero totals", () => {
    const rowA = Object.freeze({
      ...modelTotals({
        provider: "antigravity",
        model: "gemini-4-neon-h",
        costUsd: 3,
        totalTokens: 300,
        tokens: Object.freeze({
          uncachedInputTokens: 10,
          cachedInputTokens: 200,
          cacheCreationTokens: 5,
          outputTokens: 60,
          reasoningTokens: 25,
        }),
        records: 2,
        unpricedRecords: 0,
        unpricedTokens: 0,
      }),
    });
    const rowB = Object.freeze({
      ...modelTotals({
        provider: "antigravity",
        model: "gemini-pro-orchestrator-neon-high",
        costUsd: 0,
        totalTokens: 200,
        tokens: Object.freeze({
          uncachedInputTokens: 20,
          cachedInputTokens: 100,
          cacheCreationTokens: 15,
          outputTokens: 50,
          reasoningTokens: 15,
        }),
        records: 1,
        unpricedRecords: 1,
        unpricedTokens: 200,
      }),
    });
    const unpricedA = Object.freeze({
      ...modelTotals({
        provider: "antigravity",
        model: "gemini-3-flash-agent-a",
        costUsd: 0,
        totalTokens: 250,
        records: 1,
        unpricedRecords: 1,
        unpricedTokens: 250,
      }),
    });
    const unpricedB = Object.freeze({
      ...modelTotals({
        provider: "antigravity",
        model: "gemini-3-flash-agent-b-high",
        costUsd: 0,
        totalTokens: 250,
        records: 2,
        unpricedRecords: 2,
        unpricedTokens: 250,
      }),
    });
    const highCostOther = Object.freeze({
      ...modelTotals({
        provider: "codex",
        model: "gpt-5.6-sol",
        costUsd: 7,
        totalTokens: 1000,
        records: 4,
      }),
    });
    const input = Object.freeze(
      mergedUsage(Object.freeze([rowA, unpricedA, rowB, highCostOther, unpricedB])),
    );

    const condensed = condenseMergedUsageModels(input);
    expect(condensed.models.map((entry) => `${entry.provider}:${entry.model}`)).toEqual([
      "codex:gpt-5.6-sol",
      "antigravity:gemini-4-neon",
      "antigravity:gemini-3.5-flash",
    ]);

    const neon = condensed.models[1]!;
    expect(neon).toEqual({
      model: "gemini-4-neon",
      provider: "antigravity",
      costUsd: 3,
      totalTokens: 500,
      tokens: {
        uncachedInputTokens: 30,
        cachedInputTokens: 300,
        cacheCreationTokens: 20,
        outputTokens: 110,
        reasoningTokens: 40,
      },
      records: 3,
      unpricedRecords: 1,
      unpricedTokens: 200,
      costShare: 0.3,
      tokenShare: 0.25,
    });
    expect(isModelCostUnknown(neon)).toBe(false);

    const flash = condensed.models[2]!;
    expect(flash.records).toBe(3);
    expect(flash.unpricedRecords).toBe(3);
    expect(flash.unpricedTokens).toBe(500);
    expect(isModelCostUnknown(flash)).toBe(true);

    // Input rows and nested tokens remain unmodified.
    expect(rowA.tokens.uncachedInputTokens).toBe(10);
    expect(rowA.costUsd).toBe(3);

    // Zero fleet totals never produce NaN shares.
    const zeroTotals = mergedUsage(
      [
        modelTotals({ model: "gemini-4-neon-h", costUsd: 0, totalTokens: 0, records: 1 }),
        modelTotals({ model: "gemini-4-neon-high", costUsd: 0, totalTokens: 0, records: 1 }),
      ],
      { costUsd: 0, totalTokens: 0 },
    );
    const condensedZero = condenseMergedUsageModels(zeroTotals);
    expect(condensedZero.models[0]?.costShare).toBe(0);
    expect(condensedZero.models[0]?.tokenShare).toBe(0);
  });

  it("condenses mixed-version distinct machines cleanly after mergeUsage", () => {
    const machineA = environment(
      "machine-a",
      summary(
        [bucket({ model: "gemini-4-neon-h", costUsd: 6, records: 3 })],
        [{ provider: "antigravity", hostId: "host-a", homePath: "/home/a/.antigravity" }],
      ),
    );
    const machineB = environment(
      "machine-b",
      summary(
        [bucket({ model: "gemini-4-neon", costUsd: 4, records: 2 })],
        [{ provider: "antigravity", hostId: "host-b", homePath: "/home/b/.antigravity" }],
      ),
    );

    const merged = mergeUsage([machineA, machineB], USAGE_CONTRACT_VERSION);
    const condensed = condenseMergedUsageModels(merged);

    expect(condensed.costUsd).toBe(10);
    expect(condensed.records).toBe(5);
    expect(condensed.sessions).toBe(2);
    expect(condensed.models).toHaveLength(1);
    expect(condensed.models[0]).toMatchObject({
      provider: "antigravity",
      model: "gemini-4-neon",
      costUsd: 10,
      records: 5,
      costShare: 1,
      tokenShare: 1,
    });
  });

  it("preserves both same-day supplemental partial-scan variants through mergeUsage before condensing", () => {
    const sharedSource = {
      provider: "antigravity" as const,
      hostId: "shared-mac",
      homePath: "/home/alice/.antigravity",
    };
    const complete = environment(
      "old-complete",
      summary(
        [
          bucket({
            day: "2026-08-07" as UsageDay,
            sourcePath: sharedSource.homePath,
            model: "gemini-4-neon-h",
            costUsd: 5,
            records: 2,
          }),
        ],
        [sharedSource],
        {
          contractVersion: USAGE_MERGE_COMPATIBLE_SINCE,
          readAt: "2026-08-07T12:00:00.000Z",
        },
      ),
    );
    const newerPartial = environment(
      "new-partial",
      summary(
        [
          bucket({
            day: "2026-08-08" as UsageDay,
            sourcePath: sharedSource.homePath,
            model: "gemini-4-neon-h",
            costUsd: 3,
            records: 1,
          }),
          bucket({
            day: "2026-08-08" as UsageDay,
            sourcePath: sharedSource.homePath,
            model: "gemini-4-neon-high",
            costUsd: 4,
            records: 2,
          }),
        ],
        [{ ...sharedSource, status: "partial", distinctSessions: 2 }],
        {
          readAt: "2026-08-08T12:00:00.000Z",
        },
      ),
    );

    const merged = mergeUsage([complete, newerPartial], USAGE_CONTRACT_VERSION);
    expect(merged.costUsd).toBe(12);
    expect(merged.records).toBe(5);
    expect(merged.models.map((entry) => entry.model).sort()).toEqual([
      "gemini-4-neon-h",
      "gemini-4-neon-high",
    ]);

    const condensed = condenseMergedUsageModels(merged);
    expect(condensed.costUsd).toBe(12);
    expect(condensed.records).toBe(5);
    expect(condensed.models).toHaveLength(1);
    expect(condensed.models[0]).toMatchObject({
      provider: "antigravity",
      model: "gemini-4-neon",
      costUsd: 12,
      records: 5,
      costShare: 1,
      tokenShare: 1,
    });
  });

  it("documents the same-fingerprint mixed-version partial-scan boundary without diverging from mergeUsage totals", () => {
    const sharedSource = {
      provider: "antigravity" as const,
      hostId: "shared-mac",
      homePath: "/home/alice/.antigravity",
    };
    const oldComplete = environment(
      "old-server",
      summary(
        [
          bucket({
            day: "2026-08-07" as UsageDay,
            sourcePath: sharedSource.homePath,
            model: "gemini-4-neon-h",
            costUsd: 5,
            records: 2,
          }),
        ],
        [sharedSource],
        { readAt: "2026-08-07T12:00:00.000Z" },
      ),
    );
    const newerServerPartial = environment(
      "new-server",
      summary(
        [
          bucket({
            day: "2026-08-07" as UsageDay,
            sourcePath: sharedSource.homePath,
            model: "gemini-4-neon",
            costUsd: 5,
            records: 2,
          }),
        ],
        [{ ...sharedSource, status: "partial" }],
        { readAt: "2026-08-07T13:00:00.000Z" },
      ),
    );

    const merged = mergeUsage([oldComplete, newerServerPartial], USAGE_CONTRACT_VERSION);
    const condensed = condenseMergedUsageModels(merged);

    // Pinned @noli/shared/usageMerge sees distinct raw bucket keys across mixed server versions
    // on the same fingerprint; post-merge condensation stays consistent with merged totals.
    expect(merged.costUsd).toBe(10);
    expect(condensed.costUsd).toBe(merged.costUsd);
    expect(condensed.models).toHaveLength(1);
    expect(condensed.models[0]).toMatchObject({
      provider: "antigravity",
      model: "gemini-4-neon",
      costUsd: merged.costUsd,
      costShare: 1,
    });
  });
});
