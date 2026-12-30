import { AccountId } from "@noli/contracts/accounts";
import { EnvironmentId } from "@noli/contracts/baseSchemas";
import { ProviderDriverKind } from "@noli/contracts/providerInstance";
import { ClientServerSettingsPatch } from "@noli/contracts/settings";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";
import { usageAnswer } from "../../state/usage-answer";

import {
  isSubscription,
  modelPriceDraft,
  planPriceDraft,
  planPriceEdit,
  planPriceAccepted,
  type PricingTarget,
} from "./priceEdits";

const isPatch = Schema.is(ClientServerSettingsPatch);
const account = {
  id: AccountId.make("00000000-0000-4000-8000-000000000001"),
  kind: "codex",
  label: "Work",
  credentialGeneration: 1,
} as const;

const rates = { inputCostPerMillionTokens: 1, outputCostPerMillionTokens: 2 };
const machine: PricingTarget = {
  environmentId: EnvironmentId.make("machine-1"),
  sessionId: "session-a",
  writable: true,
  policy: undefined,
  supportsPrices: true,
  supportsMappings: true,
  settings: {
    usagePriceOverrides: { pro: rates },
    usageModelAliases: { preview: "pro", experimental: "preview" },
    accountPlanPrices: { [account.id]: 20 },
  },
  subscriptions: [account],
};

const locked = (setting: string) => ({
  ...machine,
  policy: { organization: "Example", lockedSettings: [setting] },
});

describe("model prices", () => {
  const add = { ...modelPriceDraft(machine), model: " fast ", input: "0,03", output: "1e-2" };
  const pro = modelPriceDraft(machine, "pro");
  const mapping = { ...pro, mode: "mapping" as const, mapping: " mini " };

  it("writes one model, distinguishing free cache from the inherited input rate", () => {
    const edit = planPriceEdit(machine, { ...add, read: "0", write: " " });
    expect(edit).toEqual({
      patch: {
        usagePriceOverrides: {
          fast: {
            inputCostPerMillionTokens: 0.03,
            outputCostPerMillionTokens: 0.01,
            cacheReadCostPerMillionTokens: 0,
          },
        },
      },
    });
    expect("patch" in edit && isPatch(edit.patch)).toBe(true);
  });

  it("rejects empty, negative, malformed and underflowing values, including optional rates", () => {
    for (const value of ["-1", "0x1", "1,000.01", "1e999", "1e-999", "NaN", "Infinity"]) {
      expect(planPriceEdit(machine, { ...add, read: value })).toEqual({ issue: "rates" });
    }
    expect(planPriceEdit(machine, { ...add, output: "" })).toEqual({ issue: "rates" });
    expect(planPriceEdit(machine, { ...add, input: " " })).toEqual({ issue: "rates" });
    expect(planPriceEdit(machine, { ...add, model: " " })).toEqual({ issue: "model" });
    expect(planPriceEdit(machine, { ...add, model: "__proto__" })).toEqual({ issue: "model" });
    expect(planPriceEdit(machine, { ...mapping, mapping: " " })).toEqual({ issue: "mapping" });
  });

  it("replaces prices and mappings atomically and clears only the selected key", () => {
    expect(planPriceEdit(machine, mapping)).toEqual({
      patch: { usagePriceOverrides: { pro: null }, usageModelAliases: { pro: "mini" } },
    });
    const preview = modelPriceDraft(machine, "preview");
    expect(planPriceEdit(machine, { ...preview, mode: "price", input: "1", output: "2" })).toEqual({
      patch: { usagePriceOverrides: { preview: rates }, usageModelAliases: { preview: null } },
    });
    expect(planPriceEdit(machine, preview, true)).toEqual({
      patch: { usageModelAliases: { preview: null } },
    });
    expect(planPriceEdit({ ...machine, supportsMappings: false }, pro, true)).toEqual({
      patch: { usagePriceOverrides: { pro: null } },
    });
  });

  it("rejects direct and indirect cycles, including cycles introduced while editing", () => {
    for (const name of ["pro", "preview", "experimental"]) {
      expect(planPriceEdit(machine, { ...mapping, mapping: name })).toEqual({ issue: "cycle" });
    }
    const live = {
      ...machine,
      settings: { ...machine.settings, usageModelAliases: { mini: "another", another: "mini" } },
    };
    expect(planPriceEdit(live, mapping)).toEqual({ issue: "cycle" });
  });

  it("does not overwrite another writer, duplicate a model, or rewrite an unchanged rate", () => {
    expect(planPriceEdit(machine, { ...pro, output: "2.00" })).toEqual({ issue: "unchanged" });
    for (const model of ["pro", "preview"]) {
      expect(planPriceEdit(machine, { ...add, model })).toEqual({ issue: "duplicate" });
    }
    const live = {
      ...machine,
      settings: {
        ...machine.settings,
        usagePriceOverrides: { pro: { ...rates, cacheReadCostPerMillionTokens: 0 } },
      },
    };
    expect(planPriceEdit(live, mapping)).toEqual({ issue: "changed" });
    expect(planPriceEdit(live, pro, true)).toEqual({ issue: "changed" });
    expect(planPriceEdit(machine, { ...pro, model: "fast" })).toEqual({ issue: "changed" });
  });

  it("checks both halves of a replacement against current policy and capabilities", () => {
    for (const live of [
      locked("usagePriceOverrides"),
      locked("usageModelAliases"),
      { ...machine, supportsMappings: false },
      { ...machine, supportsPrices: false },
    ]) {
      expect(planPriceEdit(live, mapping)).toEqual({ issue: "unavailable" });
    }
    expect(planPriceEdit(locked("usagePriceOverrides"), pro, true)).toEqual({
      issue: "unavailable",
    });
  });
});

describe("monthly plans", () => {
  const draft = { ...planPriceDraft(machine, account), monthly: "19,99" };

  it("only offers subscription kinds allowed on this machine", () => {
    for (const kind of ["codex", "claude", "antigravity"] as const) {
      expect(isSubscription({ ...account, kind }, undefined)).toBe(true);
    }
    expect(isSubscription({ ...account, kind: "codex-api-key" }, undefined)).toBe(false);
    expect(
      isSubscription(account, {
        organization: "Example",
        lockedSettings: [],
        limits: { providers: { allowedDrivers: [ProviderDriverKind.make("claudeAgent")] } },
      }),
    ).toBe(false);
  });

  it("requires a positive monthly price or explicit removal", () => {
    expect(planPriceEdit(machine, draft)).toEqual({
      patch: { accountPlanPrices: { [account.id]: 19.99 } },
    });
    expect(planPriceEdit(machine, draft, true)).toEqual({
      patch: { accountPlanPrices: { [account.id]: null } },
    });
    for (const monthly of ["", "0", "-20", "1e999"]) {
      expect(planPriceEdit(machine, { ...draft, monthly })).toEqual({ issue: "monthly" });
    }
  });

  it("revalidates account identity, policy and the existing price even on removal", () => {
    for (const live of [
      { ...machine, subscriptions: [] },
      { ...machine, subscriptions: [{ ...account, credentialGeneration: 2 }] },
      { ...machine, settings: { ...machine.settings, accountPlanPrices: {} } },
    ]) {
      expect(planPriceEdit(live, draft, true)).toEqual({ issue: "changed" });
    }
    expect(planPriceEdit(locked("accountPlanPrices"), draft)).toEqual({ issue: "unavailable" });
    expect(planPriceEdit({ ...machine, subscriptions: null }, draft)).toEqual({
      issue: "unavailable",
    });
  });

  it("keeps edits tied to their original machine and session, and blocks revoked writes", () => {
    for (const edit of [draft, modelPriceDraft(machine, "pro")]) {
      expect(
        planPriceEdit({ ...machine, environmentId: EnvironmentId.make("machine-2") }, edit, true),
      ).toEqual({ issue: "changed" });
      expect(planPriceEdit({ ...machine, sessionId: "other" }, edit, true)).toEqual({
        issue: "changed",
      });
      expect(planPriceEdit({ ...machine, writable: false }, edit, true)).toEqual({
        issue: "unavailable",
      });
    }
  });
});

it("accepts settings and accounts from an open stream and rejects an absent snapshot", () => {
  const settings = usageAnswer(AsyncResult.success(machine.settings, { waiting: true }));
  const accounts = usageAnswer(AsyncResult.success([account], { waiting: true }));
  expect(settings).toBe(machine.settings);
  expect(accounts).toEqual([account]);
  expect(usageAnswer(AsyncResult.initial(true))).toBeNull();
  expect(usageAnswer(AsyncResult.fail("disconnected"))).toBeNull();
});

it("keeps the draft when an older host silently ignores monthly prices", () => {
  const patch = { accountPlanPrices: { [account.id]: 20 } };
  const cleared = { ...machine.settings, accountPlanPrices: {} };
  expect(planPriceAccepted(patch, cleared)).toBe(false);
  expect(planPriceAccepted(patch, machine.settings)).toBe(true);
  expect(planPriceAccepted({ accountPlanPrices: { [account.id]: null } }, cleared)).toBe(true);
});
