import { useAtomValueWhileVisible } from "../features/home/home-route-visibility";
import { threadKey } from "@noli/client-runtime/state/entities";
import {
  type FleetLedger,
  type FleetLedgerGroup,
  type LedgerAnswer,
  mergeLedgers,
} from "@noli/client-runtime/state/fleet-ledger";
import { projectEnvironmentConnectionSummary } from "@noli/client-runtime/state/presentation";
import { createEnvironmentRpcQueryAtomFamily } from "@noli/client-runtime/state/runtime";
import { sessionDeniesScope } from "@noli/client-runtime/state/session";
import { visibilityParentKey } from "@noli/client-runtime/state/threads";
import { accountIdOfInstance } from "@noli/contracts/accounts";
import { AuthOrchestrationReadScope } from "@noli/contracts/auth";
import type { EnvironmentId, ThreadId } from "@noli/contracts/baseSchemas";
import type { ScopedThreadRef } from "@noli/contracts/environment";
import type { FleetUsageGroupBy, FleetUsagePeriod } from "@noli/contracts/fleetUsage";
import { isProviderDriverKind, type ProviderDriverKind } from "@noli/contracts/providerInstance";
import { WS_METHODS } from "@noli/contracts/rpc";
import { formatModelSlugName } from "@noli/shared/model";
import * as Equal from "effect/Equal";
import * as Atom from "effect/reactivity/Atom";
import { useGT, useMessages } from "gt-react-native";
import { use, useMemo } from "react";

import { connectionAtomRuntime } from "../connection/runtime";
import { NativeWorkspaceTabActivityContext } from "../native/v5-workspace-context";
import { appAtomRegistry } from "./atom-registry";
import { orchestrationEnvironment } from "./orchestration";
import { environmentPresentations } from "./presentation";
import { useMobileProjectGroupingSettings } from "./project-grouping";
import { environmentProjects } from "./projects";
import { serverEnvironment } from "./server";
import { environmentSession, readEnvironmentScope, sessionHasScope } from "./session";
import { environmentShell } from "./shell";
import { environmentThreadShells } from "./threads";
import { usageAnswer } from "./usage-answer";
import {
  ambiguousLedgerModels,
  LEDGER_USAGE_BUCKET,
  ledgerAvailability,
  ledgerGroupKey,
  ledgerProject,
  ledgerProjectNames,
  ledgerProviderLabel,
  type LedgerThread,
  ledgerThreadRef,
  ledgerThreadVisibility,
} from "./usage-ledger.logic";

export { LEDGER_USAGE_BUCKET, ledgerTokenTotal } from "./usage-ledger.logic";

interface LedgerQuery {
  readonly environmentIds: readonly EnvironmentId[];
  readonly period: FleetUsagePeriod;
  readonly groupBy: FleetUsageGroupBy;
}

export interface LedgerName {
  readonly label: string;
  readonly detail?: string;
  readonly driver?: ProviderDriverKind;
  readonly accentColor?: string;
  readonly model?: string;
}

export interface UsageLedgerState {
  readonly ledger: FleetLedger | null;
  readonly busy: boolean;
  readonly refreshing: boolean;
  readonly missing: string[];
  readonly stale: string[];
  readonly counted: string[];
  readonly pricingSource: string | null;
  readonly refresh: () => void;
  readonly nameOf: (group: FleetLedgerGroup) => LedgerName;
  readonly accountOf: (id: string) => LedgerName;
}

// The runtime remembers this signal across remounts, including a cached period
// opened after a plan was cleared in a different tab. Ignore unrelated config changes.
const planPriceSignal = Atom.family((environmentId: EnvironmentId) =>
  Atom.make(
    (get) => get(serverEnvironment.settingsValueAtom(environmentId))?.accountPlanPrices ?? null,
  ).pipe(
    Atom.withEquality(Equal.equals),
    Atom.withLabel(`mobile-usage-ledger:prices:${environmentId}`),
  ),
);

const overviewQuery = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "mobile-usage-ledger:overview",
  tag: WS_METHODS.usageLedgerOverview,
  refreshTrigger: ({ environmentId }) => planPriceSignal(environmentId),
  staleTimeMs: 60_000,
  idleTtlMs: 5 * 60_000,
});

const queryInput = (period: FleetUsagePeriod, groupBy: FleetUsageGroupBy) => ({
  period,
  groupBy,
  bucket: LEDGER_USAGE_BUCKET[period],
});

const answersAtom = Atom.family((key: string) => {
  const { environmentIds, period, groupBy } = JSON.parse(key) as LedgerQuery;
  const input = queryInput(period, groupBy);
  return Atom.make((get) => {
    const machines = new Map<EnvironmentId, string>();
    const accounts = new Map<string, LedgerName>();
    const answers: LedgerAnswer[] = [];
    const missing: string[] = [];
    const stale: string[] = [];
    const counted: string[] = [];
    let busy = false;
    let refreshing = false;
    let prices: Readonly<Record<string, number>> | undefined;
    let pricingSource: string | null = null;
    for (const environmentId of environmentIds) {
      const presentation = get(environmentPresentations.presentationAtom(environmentId));
      if (!presentation?.entry.enabled) continue;
      const {
        environmentLabel: label,
        connectionState: phase,
        isExpectedOffline,
      } = projectEnvironmentConnectionSummary(environmentId, presentation);
      machines.set(environmentId, label);
      const session = get(environmentSession.sessionStateAtom(environmentId));
      // Ledger reads are orchestration reads, independent of access to transcript diagnostics.
      if (sessionDeniesScope(session, AuthOrchestrationReadScope)) {
        missing.push(label);
        continue;
      }
      const readable = sessionHasScope(session, AuthOrchestrationReadScope);
      const result = readable ? get(overviewQuery({ environmentId, input })) : null;
      const overview = result && usageAnswer(result);
      if (phase === "connected" && result?.waiting) refreshing = true;
      const availability = ledgerAvailability({
        phase,
        expectedOffline: isExpectedOffline === true,
        failed: session._tag === "Failure" || (result?._tag === "Failure" && !result.waiting),
        hasAnswer: overview !== null,
        awaitingProjects:
          phase === "connected" &&
          groupBy === "project" &&
          !get(environmentShell.hasSnapshotAtom(environmentId)),
      });
      if (availability === "missing") missing.push(label);
      else if (availability === "waiting") busy = true;
      else if (overview !== null) {
        answers.push({ environmentId, overview });
        counted.push(label);
        if (availability === "stale") stale.push(label);
      }
      if (!readable) continue;
      const config = get(serverEnvironment.configValueAtom(environmentId));
      // Mobile has no local primary server. Prefer the first selected machine's monthly prices.
      if (pricingSource === null && config !== null && overview !== null) {
        prices = config.settings.accountPlanPrices;
        pricingSource = label;
      }
      for (const provider of config?.providers ?? []) {
        const id = accountIdOfInstance(provider.instanceId);
        if (id === undefined || accounts.has(id)) continue;
        accounts.set(id, {
          label: provider.displayName ?? ledgerProviderLabel(provider.driver),
          driver: provider.driver,
          accentColor: provider.accentColor,
        });
      }
    }
    return {
      machines,
      accounts,
      answers,
      missing,
      stale,
      counted,
      busy,
      refreshing,
      prices,
      pricingSource,
    };
  }).pipe(Atom.withEquality(Equal.equals), Atom.withLabel("mobile-usage-ledger:answers"));
});

const threadsAtom = Atom.family((key: string) => {
  const refs = JSON.parse(key) as readonly ScopedThreadRef[];
  return Atom.make((get) => {
    const threads = new Map<string, LedgerThread>();
    if (refs.length === 0) return threads;
    const hidden = get(environmentThreadShells.hiddenThreadKeysAtom);
    const hidingAnywhere = get(environmentThreadShells.anyEnvironmentHidingAtom);
    // An unlisted thread may have a hidden parent on another machine, even outside the filter.
    const settingsPending = [...get(environmentPresentations.presentationsAtom)].some(
      ([id, { entry, connection }]) =>
        entry.enabled &&
        (connection.phase === "connected" || connection.phase === "connecting") &&
        get(serverEnvironment.settingsValueAtom(id)) === null,
    );
    const unlisted = new Map<EnvironmentId, ThreadId[]>();
    for (const ref of refs) {
      const { environmentId, threadId } = ref;
      const presentation = get(environmentPresentations.presentationAtom(environmentId));
      if (
        !presentation?.entry.enabled ||
        !sessionHasScope(
          get(environmentSession.sessionStateAtom(environmentId)),
          AuthOrchestrationReadScope,
        )
      ) {
        continue;
      }
      const id = threadKey(ref);
      const shell = get(environmentThreadShells.quietThreadShellAtom(ref));
      const parentPending =
        shell !== null &&
        settingsPending &&
        visibilityParentKey(environmentId, {
          lineage: shell.lineage,
          delegatedFrom: shell.delegatedFrom ?? undefined,
        }) !== null;
      const thread = ledgerThreadVisibility({
        hidden: hidden.has(id),
        settingsReady:
          !parentPending && get(serverEnvironment.settingsValueAtom(environmentId)) !== null,
        shell,
        hidingAnywhere,
        settingsPending,
      });
      if (
        presentation.connection.phase !== "connected" &&
        (thread === null || thread.state === "loading")
      ) {
        threads.set(id, { state: "older" });
      } else if (thread !== null) threads.set(id, thread);
      else {
        const batch = unlisted.get(environmentId);
        if (batch) batch.push(threadId);
        else unlisted.set(environmentId, [threadId]);
      }
    }
    for (const [environmentId, threadIds] of unlisted) {
      const result = get(
        orchestrationEnvironment.threadLinkMetadata({ environmentId, input: { threadIds } }),
      );
      const found = usageAnswer(result);
      for (const threadId of threadIds) {
        const item = found && Object.hasOwn(found, threadId) ? found[threadId] : null;
        threads.set(
          threadKey({ environmentId, threadId }),
          item
            ? { state: "known", title: item.title, projectId: item.projectId }
            : { state: found ? "deleted" : result._tag === "Failure" ? "older" : "loading" },
        );
      }
    }
    return threads;
  }).pipe(Atom.withEquality(Equal.equals), Atom.withLabel("mobile-usage-ledger:threads"));
});

const noProjectsAtom = Atom.make<readonly never[]>([]);

export function useUsageLedger({
  environmentIds,
  period,
  groupBy,
  visibleRows,
  enabled = true,
}: LedgerQuery & { readonly visibleRows?: number; readonly enabled?: boolean }): UsageLedgerState {
  const gt = useGT();
  const messages = useMessages();
  const tab = use(NativeWorkspaceTabActivityContext);
  const active = enabled && (tab?.active ?? true);
  const state = useAtomValueWhileVisible(
    answersAtom(
      JSON.stringify({
        environmentIds: active ? [...new Set(environmentIds)] : [],
        period,
        groupBy,
      }),
    ),
    active,
  );
  const {
    machines,
    accounts,
    answers,
    prices,
    pricingSource,
    busy,
    refreshing,
    missing,
    stale,
    counted,
  } = state;
  const projects = useAtomValueWhileVisible(
    active && (groupBy === "project" || groupBy === "thread")
      ? environmentProjects.projectsAtom
      : noProjectsAtom,
    active,
  );
  const { sidebarProjectGroupingMode } = useMobileProjectGroupingSettings();
  const projectNames = useMemo(
    () => ledgerProjectNames(projects, sidebarProjectGroupingMode, messages),
    [projects, sidebarProjectGroupingMode, messages],
  );
  const ledger = useMemo(
    () => mergeLedgers(answers, ledgerGroupKey(groupBy, projectNames), prices),
    [answers, groupBy, prices, projectNames],
  );
  const groups = ledger?.groups ?? [];
  const refs =
    groupBy === "thread"
      ? groups.slice(0, visibleRows).flatMap((group) => ledgerThreadRef(group) ?? [])
      : [];
  const threads = useAtomValueWhileVisible(threadsAtom(JSON.stringify(refs)), active);
  const duplicates = ambiguousLedgerModels(
    groupBy === "model" ? groups.map((group) => group.key) : [],
  );
  const accountOf = (id: string) => accounts.get(id) ?? { label: gt`Removed account` };
  const nameOf = (group: FleetLedgerGroup): LedgerName => {
    const { environmentIds: ids } = group;
    // A model's group adds up its context sizes, and its source is only the first of them.
    const sourceKey = groupBy === "model" ? group.key : group.sourceKey;
    const [environmentId] = ids;
    const unknown = { label: gt`Unattributed` };
    if (environmentId === undefined) return unknown;
    const machine = machines.get(environmentId);
    if (groupBy === "machine") return machine ? { label: machine } : unknown;
    if (sourceKey === null) return unknown;
    const location =
      machines.size > 1 ? ids.flatMap((id) => machines.get(id) ?? []).join(", ") : undefined;
    switch (groupBy) {
      case "project":
        return {
          label:
            ledgerProject(projectNames, environmentId, sourceKey)?.label ?? gt`Removed projects`,
          detail: location,
        };
      case "thread": {
        const ref = ledgerThreadRef(group);
        const thread = ref ? threads.get(threadKey(ref)) : undefined;
        if (ref && thread?.state === "known") {
          const project =
            thread.projectId === null
              ? undefined
              : ledgerProject(projectNames, environmentId, thread.projectId);
          return {
            label: thread.title,
            detail: [project?.label, location].filter(Boolean).join(", ") || undefined,
          };
        }
        return {
          label:
            thread?.state === "deleted"
              ? gt`Deleted thread`
              : thread?.state === "hidden"
                ? gt`Hidden thread`
                : thread?.state === "older"
                  ? gt`Older thread`
                  : gt`Loading…`,
          detail: location,
        };
      }
      case "account":
        return accountOf(sourceKey);
      case "model":
        return {
          label: formatModelSlugName(sourceKey),
          model: sourceKey,
          detail: duplicates.has(sourceKey) ? sourceKey : undefined,
        };
      case "provider":
        return isProviderDriverKind(sourceKey)
          ? { label: ledgerProviderLabel(sourceKey), driver: sourceKey }
          : unknown;
    }
  };
  const refresh = () => {
    for (const environmentId of machines.keys()) {
      const presentation = appAtomRegistry.get(
        environmentPresentations.presentationAtom(environmentId),
      );
      if (
        presentation?.entry.enabled &&
        presentation.connection.phase === "connected" &&
        readEnvironmentScope(environmentId, AuthOrchestrationReadScope)
      ) {
        appAtomRegistry.refresh(
          overviewQuery({ environmentId, input: queryInput(period, groupBy) }),
        );
      }
    }
  };
  return {
    ledger,
    busy,
    refreshing,
    missing,
    stale,
    counted,
    pricingSource,
    refresh,
    accountOf,
    nameOf,
  };
}
