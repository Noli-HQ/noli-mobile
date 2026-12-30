import {
  elevenLabsIcon,
  getProviderClient,
  openRouterIcon,
  xaiIcon,
} from "@noli/client-runtime/provider-clients";
import {
  resolveProviderInstanceDisplayName,
  resolveProviderInstanceInitials,
} from "@noli/client-runtime/state/provider-instance-display";
import type { ServerProvider } from "@noli/contracts/server";
import { modelMaker } from "@noli/shared/model";
import { agentMarks, companyMarks, makerMarks } from "./providerMarks";

export interface ProviderIdentity {
  readonly provider: string | null | undefined;
  readonly standsFor?: "agent" | "account";
  readonly model?: string | null | undefined;
}

/** An account belongs to the company. A model uses its maker's mark, then its agent's. */
export function providerMark({
  provider,
  standsFor,
  model,
}: ProviderIdentity): typeof openRouterIcon | undefined {
  const account = standsFor === "account";
  // A context size can follow the slug, including inside an ACP provider/model pair.
  const slug = model?.replace(/\[\d+[km]\](?="?\]?$)/i, "");
  const maker = account ? null : modelMaker(slug);
  if (maker) return makerMarks[maker];
  // A ledger group or a custom rate can name just the model. Its family identifies
  // the maker, but cannot tell us which agent or account ran it.
  if (!provider && !account && slug) {
    const family =
      slug
        .split(/[/",[\]\s]+/)
        .filter(Boolean)
        .at(-1) ?? "";
    if (/^(?:gpt|o[134]|codex)(?:[-.:]|$)/i.test(family)) return companyMarks.openai;
    if (/^claude(?:[-.:]|$)/i.test(family)) return companyMarks.anthropic;
    if (/^gemini(?:[-.:]|$)/i.test(family)) return companyMarks.google;
    if (/^grok(?:[-.:]|$)/i.test(family)) return xaiIcon;
  }
  switch (provider) {
    case "codex":
      return account ? companyMarks.openai : agentMarks.codex;
    case "claudeAgent":
      return account ? companyMarks.anthropic : agentMarks.claudeAgent;
    case "antigravity":
      return account ? companyMarks.google : undefined;
    case "openai":
    case "anthropic":
    case "google":
    case "ollama":
      return companyMarks[provider];
    case "openrouter":
      return openRouterIcon;
    case "xai":
    case "grok":
      return xaiIcon;
    case "elevenlabs":
      return elevenLabsIcon;
    default:
      return getProviderClient(provider)?.icon;
  }
}

type Instance = Pick<ServerProvider, "driver" | "displayName" | "instanceId" | "enabled"> & {
  readonly acpRegistryAgentId?: string | undefined;
};

function badgeEntry(provider: Instance) {
  return {
    instanceId: provider.instanceId,
    driverKind: provider.driver,
    displayName: resolveProviderInstanceDisplayName(provider),
    enabled: provider.enabled,
    acpRegistryAgentId: provider.acpRegistryAgentId,
  };
}

export function instanceBadgeText(provider: Instance, providers: ReadonlyArray<Instance>) {
  return resolveProviderInstanceInitials(badgeEntry(provider), providers.map(badgeEntry));
}

/** A handoff may leave the next turn's pick on a different account. */
export function modelOnInstance(
  selection: { readonly instanceId: string; readonly model: string },
  instanceId: string | null | undefined,
) {
  return instanceId === selection.instanceId ? selection.model : undefined;
}

export function subagentModelId(agent: {
  readonly executedModel?: string | null | undefined;
  readonly modelSelection?: { readonly model: string } | null | undefined;
  readonly model: string | null;
}) {
  return (agent.executedModel ?? agent.modelSelection?.model ?? agent.model) || undefined;
}
