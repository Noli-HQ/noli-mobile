import { afterEach, beforeEach, describe, expect, it } from "@effect/vitest";
import { vi } from "vite-plus/test";

import type { ProviderOptionSelection } from "@noli/contracts/model";
import { ProviderInstanceId } from "@noli/contracts/providerInstance";
import { getProviderOptionDescriptors } from "@noli/shared/model";

import type { ModelOption } from "../../lib/modelOptions";
import { appAtomRegistry } from "../../state/atom-registry";
import { modelOptionMemoryAtom } from "../../state/use-composer-drafts";
import {
  rememberModelOptions,
  withRememberedModelOptions,
} from "../../state/use-model-option-memory";
import {
  canCommitPendingModel,
  rankCatalogModels,
  migratableFavorites,
  pendingModelAfterPress,
  planFirstRow,
} from "./thread-settings-sheet-state";

function modelOption(
  model: string,
  options: ReadonlyArray<ProviderOptionSelection> = [],
): ModelOption {
  return {
    key: `codex:${model}`,
    slug: model,
    label: model,
    subtitle: "",
    providerKey: "codex",
    providerLabel: "Codex",
    providerDriver: "codex",
    isDefault: false,
    isLegacy: false,
    capabilities: {
      optionDescriptors: [
        {
          id: "effort",
          label: "Reasoning",
          type: "select",
          options: [
            { id: "medium", label: "Medium", isDefault: true },
            { id: "high", label: "High" },
          ],
          currentValue: "medium",
        },
        {
          id: "serviceTier",
          label: "Service Tier",
          type: "select",
          options: [
            { id: "default", label: "Standard", isDefault: true },
            { id: "priority", label: "Fast" },
          ],
          currentValue: "default",
        },
      ],
    },
    selection: {
      instanceId: ProviderInstanceId.make("codex"),
      model,
      options,
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  appAtomRegistry.set(modelOptionMemoryAtom, {});
});

describe("thread settings sheet state", () => {
  it("omits only the retired instance on migration and keeps valid models named auto", () => {
    const real = { provider: ProviderInstanceId.make("opencode"), model: "auto" };
    const retired = { provider: ProviderInstanceId.make("auto"), model: "auto" };
    const stored = [real, retired];
    expect(migratableFavorites(stored)).toEqual([real]);
    expect(migratableFavorites([retired])).toEqual([]);
    expect(stored).toEqual([real, retired]);
  });

  it("finds a model whose name and query encode the same accent differently", () => {
    const model = { ...modelOption("cafe-pro"), label: "Caf\u00e9 Pro" };
    expect(rankCatalogModels([model], "Cafe\u0301 Pro", new Set())).toEqual([model]);
  });

  it("ranks exact names and alternate ids ahead of partial favorites across providers", () => {
    const partial = { ...modelOption("qwen3-pro"), label: "Qwen3 Pro" };
    const exact = {
      ...modelOption("router/qwen3"),
      label: "Qwen3",
      shortName: "Q3",
      aliases: ["qstar"],
      providerLabel: "Work",
      providerDriver: "opencode",
      subtitle: "Alibaba",
    };
    const rank = (query: string) =>
      rankCatalogModels([partial, exact], query, new Set([partial.key]));
    expect(rank("qwen3")[0]).toBe(exact);
    expect(rank("work qstar")).toEqual([exact]);
    expect(rank("  Q3  ")[0]).toBe(exact);
    expect(rank("qwn alibaba")).toEqual([exact]);
    expect(rank("router/qwen3")[0]).toBe(exact);
    expect(rank("opencode absent")).toEqual([]);
  });

  it("previews remembered options before Save when switching models", () => {
    const remembered = [
      { id: "effort", value: "high" },
      { id: "serviceTier", value: "priority" },
    ];
    rememberModelOptions("codex", "gpt-other", remembered);
    const pressed = modelOption("gpt-other");

    const pending = pendingModelAfterPress({
      current: modelOption("gpt-next"),
      pressed,
      pressedIsApplied: false,
      restoreSelection: withRememberedModelOptions,
    });

    expect(pending?.selection).toEqual({ ...pressed.selection, options: remembered });
    const preview = getProviderOptionDescriptors({
      caps: pressed.capabilities!,
      selections: pending?.selection.options,
    });
    expect(preview.map(({ id, currentValue }) => ({ id, value: currentValue }))).toEqual(
      remembered,
    );
    expect(pending?.selection).toEqual(withRememberedModelOptions(pressed.selection));
  });

  it("cannot save a staged model after sign-out removes it from the catalog", () => {
    const pending = modelOption("gemini-native");
    const group = { providerKey: "codex", providerLabel: "Codex", models: [pending] };

    expect(canCommitPendingModel(pending, [group])).toBe(true);
    expect(canCommitPendingModel(pending, [])).toBe(false);
    expect(
      canCommitPendingModel(pending, [
        {
          ...group,
          models: [{ ...pending, isUnavailable: true }],
        },
      ]),
    ).toBe(false);
  });
});

describe("the sheet's Plan first switch", () => {
  const claude = { instanceId: ProviderInstanceId.make("claude"), model: "opus" };
  const gemini = { instanceId: ProviderInstanceId.make("antigravity"), model: "gem" };
  const choice = {
    armed: true,
    allowedOn: (instanceId: ProviderInstanceId) => instanceId === claude.instanceId,
  };
  const row = (input: Partial<Parameters<typeof planFirstRow>[0]>) =>
    planFirstRow({
      choice,
      pendingModel: null,
      selectedModel: claude,
      staged: false,
      ...input,
    });

  it("shows the arm for the thread's model, and disables it on one that cannot plan", () => {
    expect(row({})).toEqual({ armed: true, disabled: false });
    expect(row({ selectedModel: gemini })).toEqual({ armed: false, disabled: true });
  });

  it("previews a pressed model's save, which disarms, until the switch is turned on again", () => {
    expect(row({ pendingModel: claude })).toEqual({ armed: false, disabled: false });
    expect(row({ pendingModel: claude, staged: true })).toEqual({ armed: true, disabled: false });
  });

  it("is absent where no choice is given", () => {
    expect(row({ choice: null })).toBeNull();
  });
});
