import { EnvironmentId } from "@noli/contracts/baseSchemas";
import { ProviderInstanceId } from "@noli/contracts/providerInstance";
import type { UsageJudgeSource } from "@noli/contracts/usage";
import { expect, it } from "vite-plus/test";
import { judgeRows } from "./judgeSources";

const sample: UsageJudgeSource = {
  instanceId: ProviderInstanceId.make("codex"),
  model: "gpt-6.3-astra",
  calls: 1,
  averageLatencyMs: 1000,
  maxLatencyMs: 1000,
  outcomes: { opinion: 1, late: 0, failed: 0, unreadable: 0 },
  callsWithTokens: 1,
  tokens: {
    uncachedInputTokens: 80,
    cachedInputTokens: 400,
    cacheCreationTokens: 20,
    outputTokens: 50,
    reasoningTokens: 25,
  },
};
const missing = {
  ...sample,
  averageLatencyMs: 3000,
  calls: 3,
  callsWithTokens: 0,
  outcomes: { opinion: 0, late: 1, failed: 1, unreadable: 1 },
};
it("weights judge wait by calls, sums tokens without reasoning twice, and preserves missing reports", () => {
  const rows = judgeRows(
    [
      { environmentId: EnvironmentId.make("a"), summary: { judge: [sample] } },
      {
        environmentId: EnvironmentId.make("b"),
        summary: { judge: [missing, { ...missing, model: "other" }] },
      },
      { environmentId: EnvironmentId.make("older"), summary: null },
    ],
    new Map(),
  );
  expect(rows[0]).toMatchObject({
    calls: 4,
    answered: 1,
    failed: 2,
    late: 1,
    averageLatencyMs: 2500,
    tokens: 550,
    callsWithTokens: 1,
  });
  expect(rows[1]).toMatchObject({ model: "other", tokens: null });
});

it("adds up an open model's context sizes, but not another maker's", () => {
  const models = [
    "mistral-5-nano",
    "mistral-5-nano-256k",
    "claude-opus-5-6",
    "claude-opus-5-6[1m]",
  ];
  const judge = models.map((model) => ({ ...sample, model }));
  const rows = judgeRows(
    [{ environmentId: EnvironmentId.make("a"), summary: { judge } }],
    new Map(),
  );
  expect(new Map(rows.map((row) => [row.model, row.calls]))).toEqual(
    new Map([
      ["mistral-5-nano", 2],
      ["claude-opus-5-6", 1],
      ["claude-opus-5-6[1m]", 1],
    ]),
  );
});
