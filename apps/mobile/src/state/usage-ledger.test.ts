import { mergeLedgers, type LedgerAnswer } from "@noli/client-runtime/state/fleet-ledger";
import type { EnvironmentProject } from "@noli/client-runtime/state/shell";
import { AuthOrchestrationReadScope, EnvironmentAuthorizationError } from "@noli/contracts/auth";
import { EnvironmentId, ProjectId } from "@noli/contracts/baseSchemas";
import type { FleetUsageSummary } from "@noli/contracts/fleetUsage";
import { ProviderDriverKind } from "@noli/contracts/providerInstance";
import { SourceControlProviderKind } from "@noli/contracts/sourceControl";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { describe, expect, it } from "vite-plus/test";

import { previousTranscript, transcriptAnswer, usageAnswer } from "./usage-answer";
import {
  ambiguousLedgerModels,
  LEDGER_USAGE_BUCKET,
  ledgerAvailability,
  ledgerGroupKey,
  ledgerProject,
  ledgerProjectNames,
  ledgerProviderLabel,
  ledgerThreadRef,
  ledgerThreadVisibility,
  ledgerTokenTotal,
} from "./usage-ledger.logic";

const laptop = EnvironmentId.make("laptop");
const host = EnvironmentId.make("host");
const tokens = { uncachedInput: 20, cachedInput: 4, cacheWrite: 5, output: 7, reasoning: 3 };
const summary: FleetUsageSummary = {
  turns: 1,
  incompleteUsageTurns: 0,
  tokens,
  costs: [{ kind: "subscription_equiv", costMicros: 100_000, turns: 1, partial: false }],
};

function answer(environmentId: EnvironmentId, key: string | null): LedgerAnswer {
  return {
    environmentId,
    overview: {
      sinceMs: 0,
      untilMs: 7 * 86_400_000,
      localMachine: environmentId,
      totals: summary,
      rows: [{ key, ...summary }],
      rest: null,
      points: [{ startMs: 0, ...summary }],
      planValues: {
        accounts: [
          {
            accountId: "account",
            monthlyPriceUsd: environmentId === laptop ? 20 : 50,
            turns: 1,
            valueMicros: 100_000,
            ratio: null,
            partial: false,
          },
        ],
        total: null,
      },
    },
  };
}

function project(environmentId: EnvironmentId): EnvironmentProject {
  return {
    environmentId,
    id: ProjectId.make(environmentId + "-checkout"),
    title: "Mobile",
    workspaceRoot: "/code/mobile",
    repositoryIdentity: {
      canonicalKey: "github.com/example/mobile",
      locator: {
        source: "git-remote",
        remoteName: "origin",
        remoteUrl: "https://github.com/example/mobile.git",
      },
      provider: SourceControlProviderKind.make("github"),
      owner: "example",
      name: "mobile",
      displayName: "Mobile",
    },
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("mobile ledger", () => {
  it("uses desktop periods, keeps unknown counts and excludes reasoning already counted in output", () => {
    expect(LEDGER_USAGE_BUCKET).toEqual({
      "24h": "hour",
      "7d": "day",
      "30d": "day",
      "90d": "week",
      "365d": "week",
    });
    expect(ledgerTokenTotal(summary)).toBe(36);
    const unknown = {
      uncachedInput: null,
      cachedInput: null,
      cacheWrite: null,
      output: null,
      reasoning: 42,
    };
    expect(ledgerTokenTotal({ ...summary, tokens: unknown })).toBeNull();
    expect(ledgerTokenTotal({ ...summary, tokens: { ...unknown, cachedInput: 0 } })).toBe(0);
  });

  it("never resurrects a previous answer through a failure after an authorization denial", () => {
    const previous = Option.some(AsyncResult.success("sensitive"));
    const denied = new EnvironmentAuthorizationError({
      requiredScope: AuthOrchestrationReadScope,
      message: "Denied",
    });
    const rejected = AsyncResult.failWithPrevious(denied, { previous });
    expect(usageAnswer(AsyncResult.success("sensitive"))).toBe("sensitive");
    expect(usageAnswer(rejected)).toBeNull();
    expect(
      usageAnswer(
        AsyncResult.failWithPrevious<string, unknown>("offline", {
          previous: Option.some(rejected),
        }),
      ),
    ).toBeNull();
    expect(usageAnswer(AsyncResult.success("fresh"))).toBe("fresh");
  });

  it("does not restore denied Judge calls from the offline transcript cache", () => {
    const saved = { judge: [{ calls: 7 }] };
    const success = AsyncResult.success(saved);
    const waiting = AsyncResult.success(saved, { waiting: true });
    const partial = { judge: [{ calls: 8 }] };
    const refresh = AsyncResult.success(partial, { waiting: true });
    const held = transcriptAnswer(success, true, null);
    expect(held).toBe(saved);
    expect(transcriptAnswer(waiting, true, held)).toBe(saved);
    expect(transcriptAnswer(refresh, true, held)).toBe(partial);
    expect(transcriptAnswer(refresh, false, held)).toBeNull();
    expect(transcriptAnswer(success, false, held)).toBe(saved);
    const denied = AsyncResult.failWithPrevious("denied", { previous: Option.some(success) });
    const cleared = transcriptAnswer(denied, true, held);
    expect(cleared).toBeNull();
    // The persisted query emits Success again on disconnect, then waits during reconnect.
    expect(transcriptAnswer(success, false, cleared)).toBeNull();
    expect(transcriptAnswer(waiting, true, cleared)).toBeNull();
    expect(transcriptAnswer(refresh, true, cleared)).toBeNull();
    expect(transcriptAnswer(success, true, cleared)).toBe(saved);
  });

  it("retains a confirmed report when the server normalizes the requested filter", () => {
    const include = [{ model: "z" }, { model: "a" }];
    const request = { include, exclude: [] };
    const saved = { modelFilter: { include: [...include].reverse() }, calls: 7 };
    const prior = { summary: saved, requestedFilter: request };
    const held = previousTranscript(prior, { include: [...include], exclude: [] });
    expect(held).toBe(saved);
    expect(transcriptAnswer(AsyncResult.success(saved), false, held)).toBe(saved);
    const partial = { ...saved, calls: 8 };
    const refreshing = AsyncResult.success(partial, { waiting: true });
    expect(transcriptAnswer(refreshing, true, held)).toBe(partial);
    expect(previousTranscript(prior, { include: [] })).toBeNull();
    expect(previousTranscript(prior, undefined)).toBeNull();
  });

  it("waits for projects and distinguishes unavailable machines from stale and pending ones", () => {
    const live = {
      phase: "connected" as const,
      expectedOffline: false,
      failed: false,
      hasAnswer: true,
      awaitingProjects: false,
    };
    expect(ledgerAvailability(live)).toBe("counted");
    expect(ledgerAvailability({ ...live, awaitingProjects: true })).toBe("waiting");
    expect(ledgerAvailability({ ...live, failed: true })).toBe("stale");
    expect(ledgerAvailability({ ...live, phase: "offline" })).toBe("stale");
    expect(ledgerAvailability({ ...live, failed: true, hasAnswer: false })).toBe("missing");
    const connecting = { ...live, phase: "connecting" as const, hasAnswer: false };
    expect(ledgerAvailability(connecting)).toBe("waiting");
    expect(ledgerAvailability({ ...connecting, expectedOffline: true })).toBe("missing");
  });

  it("follows the sidebar project grouping mode and distinguishes removed from unknown projects", () => {
    const projects = [project(laptop), project(host)];
    const names = ledgerProjectNames(projects, "repository");
    const grouped = ledgerGroupKey("project", names);
    const separate = ledgerGroupKey("project", ledgerProjectNames(projects, "separate"));
    expect(ledgerProject(names, laptop, "laptop-checkout")?.label).toBe("Mobile");
    expect(grouped(laptop, "laptop-checkout")).toBe(grouped(host, "host-checkout"));
    expect(separate(laptop, "laptop-checkout")).not.toBe(separate(host, "host-checkout"));
    expect(grouped(laptop, "gone")).toBe(grouped(host, "another-missing-project"));
    expect(grouped(laptop, "gone")).not.toBe(grouped(laptop, null));
  });

  it("merges one sign-in across machines once, with settings then answer order deciding its price", () => {
    const answers = [answer(laptop, "account"), answer(host, "account")];
    const groupBy = ledgerGroupKey("account", new Map());
    const merged = mergeLedgers(answers, groupBy, { account: 75 });
    expect(merged?.groups).toHaveLength(1);
    expect(merged?.points).toEqual([{ startMs: 0, turns: 2 }]);
    expect(merged?.planValues?.accounts).toMatchObject([
      { monthlyPriceUsd: 75, turns: 2, valueMicros: 200_000 },
    ]);
    expect(mergeLedgers(answers, groupBy)?.planValues?.accounts[0]?.monthlyPriceUsd).toBe(20);
    expect(
      mergeLedgers([...answers].reverse(), groupBy)?.planValues?.accounts[0]?.monthlyPriceUsd,
    ).toBe(50);
  });

  it("scopes identical thread ids, omitting missing and invalid ids from title lookups", () => {
    const groupBy = ledgerGroupKey("thread", new Map());
    const ledger = mergeLedgers([answer(laptop, "thread"), answer(host, "thread")], groupBy)!;
    expect(ledger.groups).toHaveLength(2);
    expect(ledger.groups.map(ledgerThreadRef)).toEqual(
      expect.arrayContaining([
        { environmentId: laptop, threadId: "thread" },
        { environmentId: host, threadId: "thread" },
      ]),
    );
    expect(ledgerThreadRef({ ...ledger.groups[0]!, sourceKey: null })).toBeNull();
    expect(ledgerThreadRef({ ...ledger.groups[0]!, sourceKey: "" })).toBeNull();
    expect(ledgerGroupKey("machine", new Map())(laptop, null)).toBe(laptop);
  });

  it("never reads metadata for unverified threads or reveals a masked shell's title", () => {
    const input = {
      hidden: false,
      settingsReady: true,
      hidingAnywhere: false,
      settingsPending: false,
      shell: null,
    };
    const shell = { title: "Confidential", projectId: null };
    expect(ledgerThreadVisibility({ ...input, shell, hidden: true })).toEqual({ state: "hidden" });
    expect(ledgerThreadVisibility({ ...input, shell, settingsReady: false })).toEqual({
      state: "loading",
    });
    expect(ledgerThreadVisibility({ ...input, hidingAnywhere: true })).toEqual({ state: "older" });
    expect(ledgerThreadVisibility({ ...input, settingsPending: true })).toEqual({
      state: "loading",
    });
    expect(ledgerThreadVisibility({ ...input, shell })).toEqual({ ...shell, state: "known" });
    expect(ledgerThreadVisibility(input)).toBeNull();
  });

  it("adds up an open model's context sizes, but not another maker's", () => {
    const models = [
      "mistral-5-nano-256k",
      "mistral-5-nano",
      "claude-opus-5-6[1m]",
      "claude-opus-5-6",
    ];
    const ledger = mergeLedgers(
      models.map((model) => answer(host, model)),
      ledgerGroupKey("model", new Map()),
    )!;
    expect(new Map(ledger.groups.map((group) => [group.key, group.turns]))).toEqual(
      new Map([
        ["mistral-5-nano", 2],
        ["claude-opus-5-6[1m]", 1],
        ["claude-opus-5-6", 1],
      ]),
    );
  });

  it("keeps distinct models identifiable when their friendly names collide", () => {
    const models = ["gpt-5.4", "openai/gpt-5.4", "claude-opus-5-6"];
    const ledger = mergeLedgers(
      models.map((model) => answer(host, model)),
      ledgerGroupKey("model", new Map()),
    )!;
    expect(ambiguousLedgerModels(ledger.groups.map((group) => group.sourceKey))).toEqual(
      new Set(["gpt-5.4", "openai/gpt-5.4"]),
    );
    expect(ambiguousLedgerModels(["gpt-5.4", "gpt-5.4", null])).toEqual(new Set());
    expect(ledgerProviderLabel(ProviderDriverKind.make("codex"))).toBe("Codex");
    expect(ledgerProviderLabel(ProviderDriverKind.make("constructor"))).toBe("constructor");
  });
});
