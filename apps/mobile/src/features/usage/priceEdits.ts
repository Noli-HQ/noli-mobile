import { accountDriverKind, AccountSignInKind, type AccountRecord } from "@noli/contracts/accounts";
import type { EnvironmentId } from "@noli/contracts/baseSchemas";
import {
  isManagedDriverAllowed,
  isManagedSettingPath,
  type ManagedPolicySummary,
} from "@noli/contracts/managedPolicy";
import type {
  ServerSettings,
  ServerSettingsPatch,
  UsageModelPriceOverride,
} from "@noli/contracts/settings";

type PricingSettings = Pick<
  ServerSettings,
  "usagePriceOverrides" | "usageModelAliases" | "accountPlanPrices"
>;
type Subscription = Pick<AccountRecord, "id" | "kind" | "label" | "credentialGeneration">;

export interface PricingTarget {
  readonly environmentId: EnvironmentId;
  readonly sessionId: string | null;
  readonly writable: boolean;
  readonly settings: PricingSettings;
  readonly policy: ManagedPolicySummary | undefined;
  readonly supportsPrices: boolean;
  readonly supportsMappings: boolean;
  readonly subscriptions: readonly Subscription[] | null;
}

export function isSubscription(account: Subscription, policy: ManagedPolicySummary | undefined) {
  const driver = accountDriverKind(account.kind);
  return (
    AccountSignInKind.literals.some((kind) => kind === account.kind) &&
    driver !== undefined &&
    isManagedDriverAllowed(policy, driver)
  );
}

export function pricePermissions(target: PricingTarget) {
  const canWrite = target.writable && target.sessionId !== null;
  return {
    prices:
      canWrite &&
      target.supportsPrices &&
      !isManagedSettingPath(target.policy, "usagePriceOverrides"),
    mappings:
      canWrite &&
      target.supportsMappings &&
      !isManagedSettingPath(target.policy, "usageModelAliases"),
    plans:
      canWrite &&
      target.subscriptions !== null &&
      !isManagedSettingPath(target.policy, "accountPlanPrices"),
  };
}

function own<T>(record: Readonly<Record<string, T>>, key: string) {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function currentModel(settings: PricingSettings, model: string) {
  return {
    price: own(settings.usagePriceOverrides, model),
    mapping: own(settings.usageModelAliases, model),
  };
}

export function modelPriceDraft(target: PricingTarget, model = "") {
  const initial = currentModel(target.settings, model);
  return {
    kind: "model" as const,
    environmentId: target.environmentId,
    sessionId: target.sessionId,
    initial: { ...initial, model },
    model,
    mode:
      initial.mapping !== undefined || !pricePermissions(target).prices
        ? ("mapping" as const)
        : ("price" as const),
    mapping: initial.mapping ?? "",
    input: initial.price?.inputCostPerMillionTokens.toString() ?? "",
    output: initial.price?.outputCostPerMillionTokens.toString() ?? "",
    read: initial.price?.cacheReadCostPerMillionTokens?.toString() ?? "",
    write: initial.price?.cacheWriteCostPerMillionTokens?.toString() ?? "",
  };
}

export function planPriceDraft(target: PricingTarget, account: Subscription) {
  const initial = target.settings.accountPlanPrices[account.id];
  return {
    kind: "plan" as const,
    environmentId: target.environmentId,
    sessionId: target.sessionId,
    account,
    initial,
    monthly: initial?.toString() ?? "",
  };
}

export type PriceDraft = ReturnType<typeof modelPriceDraft> | ReturnType<typeof planPriceDraft>;

// Blank cache fields inherit the input rate. Underflow must not silently make a rate free.
function parseRate(text: string): number | null | undefined {
  const raw = text.trim().replace(",", ".");
  if (raw === "") return undefined;
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)) return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || (value === 0 && /[1-9]/.test(raw.split(/e/i)[0] ?? "")))
    return null;
  return value;
}

function sameRates(a?: UsageModelPriceOverride, b?: UsageModelPriceOverride) {
  return (
    a?.inputCostPerMillionTokens === b?.inputCostPerMillionTokens &&
    a?.outputCostPerMillionTokens === b?.outputCostPerMillionTokens &&
    a?.cacheReadCostPerMillionTokens === b?.cacheReadCostPerMillionTokens &&
    a?.cacheWriteCostPerMillionTokens === b?.cacheWriteCostPerMillionTokens
  );
}

function formsCycle(aliases: PricingSettings["usageModelAliases"], model: string, mapping: string) {
  const seen = new Set([model]);
  for (let id: string | undefined = mapping; id !== undefined; id = own(aliases, id)) {
    if (seen.has(id)) return true;
    seen.add(id);
  }
  return false;
}

export type PriceIssue =
  | "unavailable"
  | "changed"
  | "duplicate"
  | "model"
  | "mapping"
  | "cycle"
  | "rates"
  | "monthly"
  | "unchanged";

type PriceEdit = { issue: PriceIssue } | { patch: ServerSettingsPatch };

/** Rebuild a single-entry patch from live state at commit, including after a confirmation dialog. */
export function planPriceEdit(target: PricingTarget, draft: PriceDraft, remove = false): PriceEdit {
  if (draft.environmentId !== target.environmentId || draft.sessionId !== target.sessionId)
    return { issue: "changed" };
  const allowed = pricePermissions(target);
  if (draft.kind === "plan") {
    if (!allowed.plans) return { issue: "unavailable" };
    const id = draft.account.id;
    const account = target.subscriptions?.find((entry) => entry.id === id);
    if (
      !account ||
      !isSubscription(account, target.policy) ||
      account.kind !== draft.account.kind ||
      account.credentialGeneration !== draft.account.credentialGeneration ||
      account.label !== draft.account.label ||
      target.settings.accountPlanPrices[id] !== draft.initial
    )
      return { issue: "changed" };
    const monthly = remove ? null : parseRate(draft.monthly);
    if (!remove && (monthly == null || monthly === 0)) return { issue: "monthly" };
    if (monthly === undefined || monthly === (draft.initial ?? null)) return { issue: "unchanged" };
    return { patch: { accountPlanPrices: { [id]: monthly } } };
  }

  const model = draft.model.trim();
  if (!model || model === "__proto__") return { issue: "model" };
  const { price, mapping } = currentModel(target.settings, model);
  if (draft.initial.model === "" && (price || mapping)) return { issue: "duplicate" };
  if (
    (draft.initial.model !== "" && draft.initial.model !== model) ||
    !sameRates(price, draft.initial.price) ||
    mapping !== draft.initial.mapping
  )
    return { issue: "changed" };

  const usePrice = !remove && draft.mode === "price";
  const useMapping = !remove && draft.mode === "mapping";
  if (((usePrice || price) && !allowed.prices) || ((useMapping || mapping) && !allowed.mappings)) {
    return { issue: "unavailable" };
  }

  let nextPrice: UsageModelPriceOverride | undefined;
  let nextMapping: string | undefined;
  if (useMapping) {
    nextMapping = draft.mapping.trim();
    if (!nextMapping) return { issue: "mapping" };
    if (formsCycle(target.settings.usageModelAliases, model, nextMapping))
      return { issue: "cycle" };
  } else if (usePrice) {
    const input = parseRate(draft.input);
    const output = parseRate(draft.output);
    const read = parseRate(draft.read);
    const write = parseRate(draft.write);
    if (input == null || output == null || read === null || write === null)
      return { issue: "rates" };
    nextPrice = {
      inputCostPerMillionTokens: input,
      outputCostPerMillionTokens: output,
      ...(read === undefined ? {} : { cacheReadCostPerMillionTokens: read }),
      ...(write === undefined ? {} : { cacheWriteCostPerMillionTokens: write }),
    };
  }

  const priceChanged = !sameRates(price, nextPrice);
  const mappingChanged = mapping !== nextMapping;
  if (!priceChanged && !mappingChanged) return { issue: "unchanged" };
  return {
    patch: {
      ...(priceChanged ? { usagePriceOverrides: { [model]: nextPrice ?? null } } : {}),
      ...(mappingChanged ? { usageModelAliases: { [model]: nextMapping ?? null } } : {}),
    },
  };
}

/** Older servers can ignore fields introduced after their settings schema. */
export function planPriceAccepted(patch: ServerSettingsPatch, saved: PricingSettings): boolean {
  return Object.entries(patch.accountPlanPrices ?? {}).every(
    ([id, price]) => (own(saved.accountPlanPrices, id) ?? null) === price,
  );
}
