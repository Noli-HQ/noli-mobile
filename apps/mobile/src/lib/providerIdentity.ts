import { modelIcon } from "@noli/client-runtime/model-maker-icon";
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
import { agentMarks, companyMarks } from "./providerMarks";

export interface ProviderIdentity {
  readonly provider: string | null | undefined;
  readonly standsFor?: "agent" | "account";
  readonly model?: string | null | undefined;
}

/**
 * An account belongs to the company. A model uses its own icon (`modelIcon`: its maker's or brand's
 * mark, or the generic one, where its agent runs any maker's models), then its agent's.
 */
export function providerMark({
  provider,
  standsFor,
  model,
}: ProviderIdentity): typeof openRouterIcon | undefined {
  const account = standsFor === "account";
  // A ledger group or a custom rate can name just the model, without the agent or account that ran
  // it. It reads like a model on a router, which has a mark for any model.
  const mark = account ? undefined : modelIcon(model, provider ?? "openrouter");
  if (mark) return mark;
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
