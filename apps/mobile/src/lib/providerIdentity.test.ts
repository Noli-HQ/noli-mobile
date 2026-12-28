import { describe, expect, it } from "vite-plus/test";
import { ProviderDriverKind, ProviderInstanceId } from "@noli/contracts";
import { agentMarks, companyMarks, makerMarks } from "./providerMarks";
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
    expect(mark("github/mistralai/devstral-2")).toBe(makerMarks.mistral);
    expect(mark('["router","Qwen/Qwen3-Coder"]')).toBe(makerMarks.qwen);
    expect(mark("us.deepseek.r1-v1:0")).toBe(makerMarks.deepseek);
    expect(mark("mistralproxy-1")).toBe(agentMarks.codex);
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
