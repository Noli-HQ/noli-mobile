import { describe, expect, it } from "vite-plus/test";
import { ProviderDriverKind, ProviderInstanceId } from "@noli/contracts/providerInstance";
import type { ServerProviderModel, ServerConfig } from "@noli/contracts/server";
import { buildEnrichedModelReferences } from "./enrichedLinkPresentation";
import { labeledModels, modelOnProvider, selectionLabel } from "./modelIdentity";
import { buildModelOptions } from "./modelOptions";

const model = (
  slug: string,
  overrides: Partial<ServerProviderModel> = {},
): ServerProviderModel => ({
  name: slug,
  slug,
  isCustom: false,
  capabilities: null,
  ...overrides,
});
const provider = {
  driver: ProviderDriverKind.make("opencode"),
  instanceId: ProviderInstanceId.make("opencode_work"),
  enabled: true,
  installed: true,
  auth: { status: "authenticated" },
  models: [
    model("mistralai/mistral-5-nano", { subProvider: "Mistral", aliases: ["default"] }),
    model("a/qwen3", { name: "Qwen: Qwen3", subProvider: "Qwen" }),
    model("b/qwen3", { name: "Qwen3", subProvider: "Local" }),
  ],
};

describe("model names and saved selections", () => {
  it("keeps the maker in the name and strips only an extra qualifier", () => {
    expect(labeledModels(provider.models).map((item) => item.name)).toEqual([
      "Mistral 5 Nano",
      "Qwen3",
      "Qwen3",
    ]);
    expect(selectionLabel(provider, "default")).toBe("Mistral 5 Nano");
    expect(selectionLabel(provider, "mistral-5-nano")).toBe("Mistral 5 Nano");
    expect(selectionLabel(provider, "claude-opus-5-6")).toBe("Claude Opus 5.6");
    expect(selectionLabel(provider, "newmodel-3-27b-it")).toBe("Newmodel 3 27B IT");
    expect(selectionLabel(provider, "auto")).toBe("auto");
  });

  it("shows a context size where a model is picked, not where it ran", () => {
    const sized = { ...provider, models: [model("nvidia/dory-2-128k", { name: "dory-2-128k" })] };
    const config = { providers: [sized] } as unknown as ServerConfig;
    const picked = (id: string) =>
      buildModelOptions(
        config,
        { instanceId: provider.instanceId, model: id },
        undefined,
        null,
      ).map((option) => option.label);
    expect(picked("nvidia/dory-2-128k")).toEqual(["Dory 2 128K"]);
    expect(picked("mistral-5-nano-256k")).toContain("Mistral 5 Nano 256K");
    expect(selectionLabel(sized, "nvidia/dory-2-128k")).toBe("Dory 2");
    expect(selectionLabel(sized, "mistral-5-nano-256k")).toBe("Mistral 5 Nano");
  });

  it("keeps custom names and avoids formatting collisions", () => {
    const names = ["claude-opus-5-6", "Claude Opus 5.6", "qwen3-32b"];
    expect(
      labeledModels(names.map((id, index) => model(id, { isCustom: index !== 0 }))).map(
        (item) => item.name,
      ),
    ).toEqual(names);
  });

  it("does not route ambiguous names or rewrite qualified ids", () => {
    expect(modelOnProvider(provider, "qwen3")).toBeUndefined();
    expect(modelOnProvider(provider, "other/qwen3")).toBeUndefined();
    expect(modelOnProvider(provider, "b/qwen3")?.slug).toBe("b/qwen3");
    const explicit = { models: [...provider.models, model("qwen3")] };
    expect(modelOnProvider(explicit, "qwen3")?.slug).toBe("qwen3");
    expect(
      modelOnProvider(
        { models: [...provider.models, model("unrelated", { aliases: ["default"] })] },
        "default",
      ),
    ).toBeUndefined();
  });

  it("retains the saved alias and options, but keys favorites and chips by the matching catalog entry", () => {
    const selection = {
      instanceId: provider.instanceId,
      model: "default",
      options: [{ id: "effort", value: "high" }],
    };
    const config = { providers: [provider] } as unknown as ServerConfig;
    const options = buildModelOptions(config, selection, undefined, null);
    expect(options).toHaveLength(3);
    expect(options[0]).toMatchObject({
      key: "opencode_work:mistralai/mistral-5-nano",
      label: "Mistral 5 Nano",
      aliases: ["default"],
      selection,
    });
    const source = "model:opencode_work/default";
    expect(
      buildEnrichedModelReferences([provider], new Set([source, "model:opencode_work/qwen3"])),
    ).toMatchObject([{ source, slug: "mistralai/mistral-5-nano", label: "Mistral 5 Nano" }]);
  });
});
