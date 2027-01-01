import { resolveModelShortName } from "@noli/client-runtime/provider-clients";
import type { ProviderDriverKind } from "@noli/contracts/providerInstance";
import type { ServerProvider, ServerProviderModel } from "@noli/contracts/server";
import {
  formatModelSlugName,
  modelMaker,
  modelNameWithoutContextSize,
  withModelLabels,
} from "@noli/shared/model";

type Model = Pick<ServerProviderModel, "slug" | "name" | "subProvider" | "isCustom">;

// A maker's own name stays ("Mistral 5 Nano"). A router's qualifier goes ("Mistral: …").
function withoutQualifier(model: Model, name: string) {
  const qualifier = model.subProvider?.trim();
  if (!qualifier || model.isCustom) return name;
  const escaped = qualifier.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const separator = modelMaker(model.slug) ? "\\s*[:/]\\s*" : "(?:\\s*[.:/-]\\s*|\\s+)";
  return name.replace(new RegExp(`^${escaped}${separator}`, "iu"), "").trim() || name;
}

type Catalog = ReadonlyArray<ServerProviderModel>;
const catalogLabels = new WeakMap<Catalog, Catalog>();

/** Resolve labels against the entire catalog, including models hidden from this picker. */
export function labeledModels(models: Catalog): Catalog {
  const cached = catalogLabels.get(models);
  if (cached) return cached;
  const cleaned = models.map((model) => {
    const name = withoutQualifier(model, model.name);
    return name === model.name ? model : { ...model, name };
  });
  const labels = withModelLabels(cleaned);
  catalogLabels.set(models, labels);
  return labels;
}

export function shortModelLabel(
  model: ServerProviderModel,
  driver: ProviderDriverKind | undefined,
) {
  const shortName = resolveModelShortName(model, driver);
  return shortName ? withoutQualifier(model, shortName) : undefined;
}

const normalized = (value: string) => value.trim().toLowerCase().normalize("NFC");

/**
 * Match saved names only on the selected instance. A bare id that several backends offer
 * must never pick the first account or inherit its options.
 */
export function modelOnProvider(provider: Pick<ServerProvider, "models"> | undefined, id: string) {
  if (!provider) return undefined;
  const models = labeledModels(provider.models);
  const direct = models.find((candidate) => candidate.slug === id);
  if (direct) return direct;
  const key = normalized(id);
  if (!key) return undefined;
  const matches = models.filter(
    (model, index) =>
      (!key.includes("/") && normalized(model.slug).endsWith(`/${key}`)) ||
      model.aliases?.some((alias) => normalized(alias) === key) ||
      normalized(model.name) === key ||
      normalized(provider.models[index]!.name) === key,
  );
  return matches.length === 1 ? matches[0] : undefined;
}

/** Names a model that ran, so without its context size. A picker shows the size (`ModelOption`). */
export function selectionLabel(
  provider: Pick<ServerProvider, "models" | "driver"> | undefined,
  id: string,
) {
  const listed = modelOnProvider(provider, id);
  if (!listed) return formatModelSlugName(id);
  const model = { ...listed, name: modelNameWithoutContextSize(listed) };
  return shortModelLabel(model, provider?.driver) ?? model.name;
}
