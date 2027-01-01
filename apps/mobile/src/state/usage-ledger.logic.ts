import type { EnvironmentConnectionPhase } from "@noli/client-runtime/connection";
import { projectKey, threadKey } from "@noli/client-runtime/state/entities";
import type { FleetLedgerGroup } from "@noli/client-runtime/state/fleet-ledger";
import { buildHomeProjectScopes } from "@noli/client-runtime/state/home-project-scopes";
import { type EnvironmentId, ProjectId, ThreadId } from "@noli/contracts/baseSchemas";
import type { ScopedThreadRef } from "@noli/contracts/environment";
import type {
  FleetUsageBucket,
  FleetUsageGroupBy,
  FleetUsagePeriod,
  FleetUsageSummary,
} from "@noli/contracts/fleetUsage";
import { PROVIDER_DISPLAY_NAMES } from "@noli/contracts/model";
import type { ProviderDriverKind } from "@noli/contracts/providerInstance";
import { formatModelSlugName, withoutContextSize } from "@noli/shared/model";
import * as Schema from "effect/Schema";

export const LEDGER_USAGE_BUCKET: Record<FleetUsagePeriod, FleetUsageBucket> = {
  "24h": "hour",
  "7d": "day",
  "30d": "day",
  "90d": "week",
  "365d": "week",
};

/** Reasoning is already included in output. All counts unknown is different from a reported zero. */
export function ledgerTokenTotal({ tokens }: FleetUsageSummary): number | null {
  const known = [tokens.uncachedInput, tokens.cachedInput, tokens.cacheWrite, tokens.output].filter(
    (value) => value !== null,
  );
  return known.length === 0 ? null : known.reduce((sum, value) => sum + value, 0);
}

export function ledgerAvailability(input: {
  readonly phase: EnvironmentConnectionPhase;
  readonly expectedOffline: boolean;
  readonly failed: boolean;
  readonly hasAnswer: boolean;
  readonly awaitingProjects: boolean;
}): "counted" | "stale" | "waiting" | "missing" {
  const connected = input.phase === "connected";
  if (input.hasAnswer && !(connected && input.awaitingProjects)) {
    return connected && !input.failed ? "counted" : "stale";
  }
  if (!input.failed && (connected || (input.phase === "connecting" && !input.expectedOffline))) {
    return "waiting";
  }
  return "missing";
}

const isProjectId = Schema.is(ProjectId);
const isThreadId = Schema.is(ThreadId);

type ProjectNames = ReadonlyMap<string, { readonly key: string; readonly label: string }>;

export function ledgerProjectNames(
  projects: Parameters<typeof buildHomeProjectScopes>[0]["projects"],
  projectGroupingMode: Parameters<typeof buildHomeProjectScopes>[0]["projectGroupingMode"],
  messages?: Parameters<typeof buildHomeProjectScopes>[1],
): ProjectNames {
  const groups = buildHomeProjectScopes(
    { projects, projectGroupingMode, environmentId: null },
    messages,
  );
  return new Map(
    groups.flatMap(({ key, title, projectRefs }) =>
      projectRefs.map((ref) => [projectKey(ref), { key, label: title }] as const),
    ),
  );
}

export function ledgerProject(projects: ProjectNames, environmentId: EnvironmentId, id: string) {
  return isProjectId(id) ? projects.get(projectKey({ environmentId, projectId: id })) : undefined;
}

/** The project list can group repositories together, but a thread id is local to one machine. */
export function ledgerGroupKey(groupBy: FleetUsageGroupBy, projects: ProjectNames) {
  return (environmentId: EnvironmentId, key: string | null): string | null => {
    if (groupBy === "machine") return environmentId;
    if (key === null) return null;
    if (groupBy === "project")
      return ledgerProject(projects, environmentId, key)?.key ?? "\0removed";
    if (groupBy === "thread") {
      return isThreadId(key) ? threadKey({ environmentId, threadId: key }) : null;
    }
    return groupBy === "model" ? withoutContextSize(key) : key;
  };
}

export function ledgerThreadRef(group: FleetLedgerGroup): ScopedThreadRef | null {
  const [environmentId] = group.environmentIds;
  return environmentId !== undefined && isThreadId(group.sourceKey)
    ? { environmentId, threadId: group.sourceKey }
    : null;
}

export type LedgerThread =
  | { readonly state: "known"; readonly title: string; readonly projectId: ProjectId | null }
  | { readonly state: "hidden" | "older" | "deleted" | "loading" };

/** Only a null result permits a metadata lookup. Omitted shells lack tags and parent references. */
export function ledgerThreadVisibility(input: {
  readonly hidden: boolean;
  readonly settingsReady: boolean;
  readonly shell: { readonly title: string; readonly projectId: ProjectId | null } | null;
  readonly hidingAnywhere: boolean;
  readonly settingsPending: boolean;
}): LedgerThread | null {
  if (input.hidden) return { state: "hidden" };
  if (!input.settingsReady) return { state: "loading" };
  if (input.shell !== null) {
    return { state: "known", title: input.shell.title, projectId: input.shell.projectId };
  }
  if (input.hidingAnywhere) return { state: "older" };
  return input.settingsPending ? { state: "loading" } : null;
}

export function ledgerProviderLabel(driver: ProviderDriverKind): string {
  return Object.hasOwn(PROVIDER_DISPLAY_NAMES, driver)
    ? (PROVIDER_DISPLAY_NAMES[driver] ?? driver)
    : driver;
}

/** Keep the original slug as a diagnostic only where two model labels would otherwise match. */
export function ambiguousLedgerModels(models: readonly (string | null)[]): ReadonlySet<string> {
  const first = new Map<string, string>();
  const ambiguous = new Set<string>();
  for (const sourceKey of models) {
    if (sourceKey === null) continue;
    const label = formatModelSlugName(sourceKey);
    const id = first.get(label);
    if (id === undefined) first.set(label, sourceKey);
    else if (id !== sourceKey) {
      ambiguous.add(id);
      ambiguous.add(sourceKey);
    }
  }
  return ambiguous;
}
