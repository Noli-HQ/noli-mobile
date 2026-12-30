import { AUTO_EFFORT_CHOICE_ID } from "@noli/contracts/autoSelection";
import type { ProviderOptionDescriptor } from "@noli/contracts/model";
import { REASONING_EFFORT_OPTION_IDS } from "@noli/client-runtime/state/thread-execution";
import { getDescriptorStringValue, isReasoningSelect } from "@noli/client-runtime/model-traits";
import { DEFAULT_VARIANT_CHOICE_ID } from "@noli/shared/model";
import { type EffortRank, effortRankForLevels, effortRankForName } from "@noli/shared/brand/effort";

const NAMED_LEVELS = new Set([
  "ultracode",
  "max",
  "persistent",
  "default",
  "ultra",
  AUTO_EFFORT_CHOICE_ID,
  DEFAULT_VARIANT_CHOICE_ID,
]);
const OFF_LEVELS = new Set(["off", "none"]);

/**
 * Mirrors desktop runEffort.resolveEffortGlyph and ComposerModelEffort. Agent-specific levels
 * can run high to low and get their rank by position. Auto has a wand, never a full meter.
 */
export function effortMeterRank(
  descriptor: ProviderOptionDescriptor | undefined,
  level: string | null,
): EffortRank | undefined {
  if (!descriptor || !isReasoningSelect(descriptor) || !level || level === AUTO_EFFORT_CHOICE_ID) {
    return undefined;
  }
  if (level === "default" || level === DEFAULT_VARIANT_CHOICE_ID) return 0;
  const special = (id: string) =>
    NAMED_LEVELS.has(id) || descriptor.promptInjectedValues?.includes(id);
  const levels = descriptor.options.filter(({ id }) => !special(id));
  if (
    special(level) ||
    levels.length < 2 ||
    levels.length > 7 ||
    levels.every(({ id }) => effortRankForName(id) !== undefined)
  )
    return effortRankForName(level);

  if (OFF_LEVELS.has(levels.at(-1)!.id)) levels.reverse();
  const index = levels.findIndex(({ id }) => id === level);
  if (index < 0) return effortRankForName(level);
  const off = OFF_LEVELS.has(levels[0]!.id) ? 1 : 0;
  return effortRankForLevels(levels.length - off, index + 1 - off);
}

/**
 * A run reports the level actually sent to the harness, even if the picker is on Auto. A
 * removed model or a linked account may have no catalog here, so fall back to named levels.
 */
export function runEffortRank(
  descriptors: ReadonlyArray<ProviderOptionDescriptor>,
  options: ReadonlyArray<{ readonly id: string; readonly value: boolean | string }> | undefined,
  automaticLevel: string | undefined,
): EffortRank {
  const reasoning = descriptors.find(isReasoningSelect);
  const level =
    automaticLevel ??
    (reasoning
      ? (options?.find((option) => option.id === reasoning.id)?.value ??
        getDescriptorStringValue(reasoning))
      : options?.find(
          (option) =>
            typeof option.value === "string" && REASONING_EFFORT_OPTION_IDS.includes(option.id),
        )?.value);
  if (typeof level !== "string") return 0;
  return effortMeterRank(reasoning, level) ?? effortRankForName(level) ?? 0;
}
