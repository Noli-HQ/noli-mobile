import { rankModelPickerSearch } from "@noli/client-runtime/model-search";
import { isRetiredAutoModel } from "../../lib/retiredAutoModel";
import { searchableModel, type ModelOption, type ProviderGroup } from "../../lib/modelOptions";
import type { ModelSelection } from "@noli/contracts/modelSelection";
import type { ProviderInstanceId } from "@noli/contracts/providerInstance";

/** A retired Auto placeholder must not claim a server's empty favorites on migration. */
export function migratableFavorites<T extends { readonly provider: ProviderInstanceId }>(
  favorites: ReadonlyArray<T>,
) {
  return favorites.filter(({ provider }) => !isRetiredAutoModel({ instanceId: provider }));
}

export function modelFavoriteKey(provider: ProviderInstanceId, model: string): string {
  return `${provider}:${model}`;
}

export function favoritesFirst(
  models: ReadonlyArray<ModelOption>,
  favoriteKeys: ReadonlySet<string>,
): ReadonlyArray<ModelOption> {
  const favorites: ModelOption[] = [];
  const others: ModelOption[] = [];
  for (const model of models) {
    (favoriteKeys.has(model.key) ? favorites : others).push(model);
  }
  return [...favorites, ...others];
}

export function rankCatalogModels(
  models: ReadonlyArray<ModelOption>,
  query: string,
  favoriteKeys: ReadonlySet<string>,
) {
  const normalize = (value: string) => value.trim().toLowerCase().normalize("NFC");
  const needle = normalize(query);
  const ranked = rankModelPickerSearch(models, query, (model) => ({
    ...searchableModel(model),
    isFavorite: favoriteKeys.has(model.key),
  }));
  // The shared scorer ranks names first. Also honor a pasted exact id or a server alias.
  const priority = (model: ModelOption) => {
    if (normalize(model.slug) === needle) return 0;
    if (
      normalize(model.label) === needle ||
      (model.shortName && normalize(model.shortName) === needle)
    )
      return 1;
    return model.aliases?.some((alias) => normalize(alias) === needle) ? 2 : 3;
  };
  return ranked.sort((left, right) => priority(left) - priority(right));
}

export function favoriteCatalogModels(
  providerGroups: ReadonlyArray<ProviderGroup>,
  favoriteKeys: ReadonlySet<string>,
): ReadonlyArray<ModelOption> {
  if (favoriteKeys.size === 0) {
    return [];
  }
  return providerGroups.flatMap((group) =>
    group.models.filter(
      (model) =>
        favoriteKeys.has(model.key) &&
        !group.subProviders?.some(
          (subProvider) =>
            subProvider.name === model.subtitle && subProvider.unavailableReason !== undefined,
        ),
    ),
  );
}

export function visibleCatalogModels(input: {
  readonly models: ReadonlyArray<ModelOption>;
  readonly favoriteKeys: ReadonlySet<string>;
  readonly favoritesOnly: boolean;
  readonly showLegacy: boolean;
  readonly isDisplayed: (model: ModelOption) => boolean;
}): ReadonlyArray<ModelOption> {
  const catalogModels =
    input.showLegacy || input.favoritesOnly
      ? input.models
      : input.models.filter(
          (model) =>
            !model.isLegacy || input.isDisplayed(model) || input.favoriteKeys.has(model.key),
        );
  return favoritesFirst(
    catalogModels.filter((model) => !input.favoritesOnly || input.favoriteKeys.has(model.key)),
    input.favoriteKeys,
  );
}

export function pendingModelAfterPress(input: {
  readonly current: ModelOption | null;
  readonly pressed: ModelOption;
  readonly pressedIsApplied: boolean;
  readonly restoreSelection?: (selection: ModelSelection) => ModelSelection;
}): ModelOption | null {
  if (input.pressedIsApplied) {
    return null;
  }
  if (input.current?.key === input.pressed.key) {
    return input.current;
  }
  return input.restoreSelection
    ? { ...input.pressed, selection: input.restoreSelection(input.pressed.selection) }
    : input.pressed;
}

export function canCommitPendingModel(
  pending: ModelOption,
  groups: ReadonlyArray<ProviderGroup>,
): boolean {
  return groups.some((group) =>
    group.models.some(
      (model) => model.key === pending.key && !model.isUnavailable && !model.isHidden,
    ),
  );
}

export function providerSectionIsCollapsed(input: {
  readonly defaultExpanded: boolean;
  readonly hasExpansionOverride: boolean;
  readonly isNarrowed: boolean;
}): boolean {
  if (input.isNarrowed) {
    return false;
  }
  return input.defaultExpanded ? input.hasExpansionOverride : !input.hasExpansionOverride;
}

/**
 * The sheet's Plan first switch, or null where it offers none: no choice was given, or Auto holds
 * the model and no model is pressed. A pressed model, once saved, disarms Plan first (a manual pick
 * wins), so while one is pending the switch shows what was staged for it instead.
 */
export function planFirstRow(input: {
  readonly choice: {
    readonly armed: boolean;
    readonly allowedOn: (instanceId: ProviderInstanceId) => boolean;
  } | null;
  readonly pendingModel: ModelSelection | null;
  readonly selectedModel: ModelSelection | null;
  readonly staged: boolean;
}): { readonly armed: boolean; readonly disabled: boolean } | null {
  const model = input.pendingModel ?? input.selectedModel;
  if (input.choice === null || model === null) return null;
  const allowed = input.choice.allowedOn(model.instanceId);
  return {
    armed: allowed && (input.pendingModel !== null ? input.staged : input.choice.armed),
    disabled: !allowed,
  };
}
