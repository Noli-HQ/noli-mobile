import type { MergedUsage, ModelTotals } from "@noli/shared/usageMerge";

const EXACT_ALIASES: ReadonlyMap<string, string> = new Map([
  ["gemini-3.7-flash-safety-le", "gemini-3.7-flash"],
  ["gemini-pro-orchestrator-neon", "gemini-4-neon"],
  ["gemini-pro-orchestrator-argon", "gemini-4-argon"],
  ["gemini-pro-orchestrator-g1-pro", "gemini-4-argon"],
  ["gemini-pro-orchestrator", "gemini-4-carbon"],
]);

const GEMINI_3_FLASH_AGENT_RE = /^gemini-3-flash-(?:agent(?:-[ab])?|[ab])$/;
const VARIANT_SUFFIX_RE =
  /-(?:extra-low|extra-high|xhigh|low|medium|high|tiered|control|thinking|agent|orchestrator|trial|n|r)$/;
const GEMINI_SINGLE_LETTER_SUFFIX_RE = /^gemini-[^-].*-[hb]$/;

/**
 * Normalizes an Antigravity usage model slug to its canonical base model so effort and routing
 * variants condense cleanly in Usage breakdown without affecting non-Antigravity providers.
 */
export function normalizeAntigravityUsageModel(rawModel: string): string {
  const trimmed = rawModel.trim();
  if (trimmed.length === 0 || /\s/.test(trimmed)) return trimmed;

  let current = trimmed.toLowerCase();
  let matched = false;

  while (true) {
    const alias = EXACT_ALIASES.get(current);
    if (alias !== undefined) return alias;
    if (GEMINI_3_FLASH_AGENT_RE.test(current)) return "gemini-3.5-flash";

    let next = current.replace(VARIANT_SUFFIX_RE, "");
    if (next === current && GEMINI_SINGLE_LETTER_SUFFIX_RE.test(current)) {
      next = current.slice(0, -2);
    }
    if (next.length > 0 && next.length < current.length) {
      current = next;
      matched = true;
      continue;
    }
    break;
  }

  if (current === "gemini-3-flash") return "gemini-3-flash-preview";
  return matched ? current : trimmed;
}

/**
 * Condenses Antigravity effort/routing variants inside `merged.models` *after* `mergeUsage(...)`
 * so `claimSources` partial-scan bucket keys, provider attribution, server `modelFilter`, and
 * `UsagePricing` overrides stay intact.
 */
export function condenseMergedUsageModels(merged: MergedUsage): MergedUsage {
  if (
    merged.models.length === 0 ||
    !merged.models.some((entry) => entry.provider === "antigravity")
  ) {
    return merged;
  }

  const grouped = new Map<string, ModelTotals>();
  let changed = false;

  for (const entry of merged.models) {
    const canonicalModel =
      entry.provider === "antigravity" ? normalizeAntigravityUsageModel(entry.model) : entry.model;
    if (canonicalModel !== entry.model) changed = true;

    const key = `${entry.provider}\0${canonicalModel}`;
    const existing = grouped.get(key);
    if (existing === undefined) {
      grouped.set(key, {
        ...entry,
        model: canonicalModel,
        tokens: { ...entry.tokens },
      });
      continue;
    }

    changed = true;
    const costUsd = existing.costUsd + entry.costUsd;
    const totalTokens = existing.totalTokens + entry.totalTokens;
    grouped.set(key, {
      model: canonicalModel,
      provider: existing.provider,
      costUsd,
      totalTokens,
      tokens: {
        uncachedInputTokens: existing.tokens.uncachedInputTokens + entry.tokens.uncachedInputTokens,
        cachedInputTokens: existing.tokens.cachedInputTokens + entry.tokens.cachedInputTokens,
        cacheCreationTokens: existing.tokens.cacheCreationTokens + entry.tokens.cacheCreationTokens,
        outputTokens: existing.tokens.outputTokens + entry.tokens.outputTokens,
        reasoningTokens: existing.tokens.reasoningTokens + entry.tokens.reasoningTokens,
      },
      records: existing.records + entry.records,
      unpricedRecords: existing.unpricedRecords + entry.unpricedRecords,
      unpricedTokens: existing.unpricedTokens + entry.unpricedTokens,
      costShare: merged.costUsd === 0 ? 0 : costUsd / merged.costUsd,
      tokenShare: merged.totalTokens === 0 ? 0 : totalTokens / merged.totalTokens,
    });
  }

  if (!changed) return merged;

  const models = [...grouped.values()].sort(
    (a, b) => b.costUsd - a.costUsd || b.totalTokens - a.totalTokens,
  );
  return { ...merged, models };
}
