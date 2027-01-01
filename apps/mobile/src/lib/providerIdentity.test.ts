import { describe, expect, it } from "vite-plus/test";
import { ProviderDriverKind, ProviderInstanceId } from "@noli/contracts/providerInstance";
import {
  CLAUDE_ICON,
  GENERIC_MODEL_ICON,
  MODEL_MAKER_ICONS,
} from "@noli/client-runtime/model-maker-icon";
import { agentMarks, companyMarks } from "./providerMarks";
import {
  instanceBadgeText,
  modelOnInstance,
  providerMark,
  subagentModelId,
} from "./providerIdentity";

describe("Noli marks", () => {
  it("distinguishes an agent from the company on its account", () => {
    expect(providerMark({ provider: "codex" })).toBe(agentMarks.codex);
    expect(providerMark({ provider: "claudeAgent" })).toBe(agentMarks.claudeAgent);
    const account = (provider: string) =>
      providerMark({ provider, standsFor: "account", model: "qwen3" });
    expect(account("codex")).toBe(companyMarks.openai);
    expect(account("claudeAgent")).toBe(companyMarks.anthropic);
    expect(account("antigravity")).toBe(companyMarks.google);
    expect(providerMark({ provider: "unknown" })).toBeUndefined();
    expect(providerMark({ provider: null })).toBeUndefined();
    expect(providerMark({ provider: "opencode" })).toBeDefined();
  });

  it("uses a maker behind a router without mistaking similarly named models", () => {
    const mark = (model: string) => providerMark({ provider: "codex", model });
    expect(mark("github/mistralai/devstral-2")).toBe(MODEL_MAKER_ICONS.mistral);
    expect(mark('["router","Qwen/Qwen3-Coder"]')).toBe(MODEL_MAKER_ICONS.qwen);
    expect(mark("us.deepseek.r1-v1:0")).toBe(MODEL_MAKER_ICONS.deepseek);
    expect(mark("Huihui-Qwen3.8-27B-abliterated")).toBe(MODEL_MAKER_ICONS.qwen);
    expect(mark("mistralproxy-1")).toBe(agentMarks.codex);
  });

  it("uses a maker when only a usage model ID is known", () => {
    const mark = (model: string) => providerMark({ provider: null, model });
    expect(mark("gpt-6.3-astra")).toBe(MODEL_MAKER_ICONS.openai);
    expect(mark("anthropic/claude-opus-5-6")).toBe(CLAUDE_ICON);
    expect(mark("claude-opus-5-6[1m]")).toBe(CLAUDE_ICON);
    expect(mark("us.anthropic.claude-opus-5-6-v1:0")).toBe(CLAUDE_ICON);
    expect(mark('["router","claude-opus-5-6[1m]"]')).toBe(CLAUDE_ICON);
    expect(mark('["router","Qwen/Qwen3-Coder[128k]"]')).toBe(MODEL_MAKER_ICONS.qwen);
    expect(mark("gemini-4-neon")).toBe(MODEL_MAKER_ICONS.google);
    // Only the path names this one's maker, so the whole id has to reach the lookup.
    expect(mark("nvidia/LocateAnything-3B")).toBe(MODEL_MAKER_ICONS.nvidia);
    expect(mark("openai/gpt-6-luna")).toBe(MODEL_MAKER_ICONS.openai);
    expect(mark("gptproxy")).toBe(GENERIC_MODEL_ICON);
    expect(mark("team-model")).toBe(GENERIC_MODEL_ICON);
  });

  it("shows a model's own icon, never an agent's, on a provider that runs any maker's models", () => {
    const own = providerMark({ provider: "opencode" });
    const mark = (model: string, provider = "opencode") => providerMark({ provider, model });
    expect(mark("newmodel-3-27b-it")).toBe(GENERIC_MODEL_ICON);
    expect(mark("dory-2-128k")).toBe(MODEL_MAKER_ICONS.nvidia);
    expect(mark("claude-opus-5-6")).toBe(CLAUDE_ICON);
    expect(mark("gpt-6-luna")).toBe(MODEL_MAKER_ICONS.openai);
    expect(mark("claude-opus-5-6", "claudeAgent")).toBe(agentMarks.claudeAgent);
    expect(mark("gpt-6-luna", "codex")).toBe(agentMarks.codex);
    expect(mark("newmodel-3-27b-it", "codex")).toBe(agentMarks.codex);
    expect(
      providerMark({ provider: "opencode", standsFor: "account", model: "newmodel-3-27b-it" }),
    ).toBe(own);
  });

  it("separates colliding account initials on the same machine", () => {
    const account = (name: string) => ({
      driver: ProviderDriverKind.make("codex"),
      instanceId: ProviderInstanceId.make(name),
      enabled: true,
      displayName: `Work team · ${name}`,
    });
    const siblings = [account("Owen"), account("Angel")];
    expect(siblings.map((item) => instanceBadgeText(item, siblings))).toEqual(["OW", "AN"]);
    expect(instanceBadgeText(siblings[0]!, [siblings[0]!])).toBe("WT");
  });

  it("follows a subagent's executed model and never borrows the next account's model", () => {
    const selection = { instanceId: "work", model: "qwen3" };
    expect(modelOnInstance(selection, "work")).toBe("qwen3");
    expect(modelOnInstance(selection, "home")).toBeUndefined();
    expect(subagentModelId({ model: null, modelSelection: selection })).toBe("qwen3");
    expect(
      subagentModelId({ model: null, modelSelection: selection, executedModel: "deepseek-v4" }),
    ).toBe("deepseek-v4");
  });
});
