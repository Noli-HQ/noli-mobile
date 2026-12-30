import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  hostFreezeNotice,
  pullRequestRoutingConnectionKey,
  pullRequestRoutingPermissionFor,
  type PullRequestRoutingPermission,
} from "@noli/client-runtime/connection";
import { errorDisplayMessage } from "@noli/client-runtime/errors";
import { settlePromise, squashAtomCommandFailure } from "@noli/client-runtime/state/runtime";
import { AuthOrchestrationReadScope } from "@noli/contracts/auth";
import type { EnvironmentId } from "@noli/contracts/baseSchemas";
import { resolveMachineBadge, resolveMachineIcon } from "@noli/contracts/server";
import { useNavigation } from "@react-navigation/native";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { msg, T, useGT, useMessages, Var, type Msg } from "gt-react-native";
import { useContext, useRef, useState } from "react";
import { View } from "react-native";

import { MachineIcon } from "../../components/MachineIcon";
import { machineLookLabel } from "@noli/client-runtime/machine-icon-labels";
import { ProviderIcon } from "../../components/ProviderIcon";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import * as Dialog from "../../components/ui/Dialog";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { ListChoiceRow } from "../../components/ui/ListChoiceRow";
import { Notice } from "../../components/ui/Notice";
import { ThemedSwitch } from "../../components/ui/ThemedSwitch";
import { environmentCatalog } from "../../connection/catalog";
import {
  confirmForgetMachine,
  forgetMachine,
  forgetPairedMachine,
  handOverMachine,
  retryMachine,
  retryPairedMachine,
  serverUpdateAtom,
  setMachineEnabled,
} from "../../connection/mesh/machines";
import { m } from "../../i18n/messages";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { environmentPresentations } from "../../state/presentation";
import { mobilePreferencesAtom } from "../../state/preferences";
import type { ConnectedEnvironmentSummary } from "../../state/remote-runtime-types";
import { serverEnvironment } from "../../state/server";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  useRemoteConnections,
  type RemoveEnvironmentPressOutcome,
} from "../../state/use-remote-environment-registry";
import {
  ConnectionDiagnosisDetails,
  useConnectionDiagnosis,
} from "../connection/ConnectionDiagnosisDetails";
import { ConnectionTraceId } from "../connection/ConnectionTraceId";
import { environmentStatusText } from "../connection/environmentStatusText";
import { LinkedEnvironmentsSection } from "../connection/LinkedEnvironmentsSection";
import { SettingsRow } from "../settings/components/SettingsRow";
import { SettingsSection } from "../settings/components/SettingsSection";
import { SettingsSwitchRow } from "../settings/components/SettingsSwitchRow";
import { currentFlowEpoch } from "./browser-sign-in";
import { confirmForgetUnregistered, confirmHandOver } from "./confirmations";
import {
  type MeshCommands,
  type NodeView,
  settled,
  useForgetOutcomeMessage,
  useMeshTopologyData,
} from "./hooks";
import { canHandOver } from "./machine-list";
import { canOfferPairAgain, resolveMachineDetailTarget, type MobileMachineNode } from "./mesh-map";
import { ProblemNotice } from "./RetiredMachinesSection";
import { ServerUpdate } from "./ServerUpdate";

const PR_ROUTING_OPTIONS: ReadonlyArray<{
  readonly value: PullRequestRoutingPermission;
  readonly label: string | Msg;
  readonly description: string;
}> = [
  {
    value: "off",
    label: msg({ context: "pull request routing permission" })`Off`,
    description: msg("Keep source control requests on this environment."),
  },
  {
    value: "read",
    label: msg("Read PRs"),
    description: msg("Share PR data with other enabled environments."),
  },
  {
    value: "read-write",
    label: msg("Read and act"),
    description: msg(
      "Actions may use broader source control permissions than the original environment.",
    ),
  },
];

export interface MeshMachineDetailContentProps {
  /** Instance-keyed detail (SettingsMeshMachineDetail & Connections): strictly requires matching owned node. */
  readonly instanceId?: string;
  /** Legacy environment-keyed detail (SettingsEnvironmentDetail): allows fallback ONLY when `instanceId === undefined`. */
  readonly environmentId?: EnvironmentId;
  readonly view: NodeView;
  readonly commands: MeshCommands;
  /** True when hosted inside the Connections formSheet (hides Friends sheet link to avoid sheet-over-sheet). */
  readonly inSheet?: boolean;
  readonly onPairAgain: (instanceId: string) => void;
  /** Called ONLY when Forget actually deletes the machine/environment, with the pre-command `flowEpoch`. */
  readonly onForgotten: (message: string, startEpoch: number) => void;
}

/**
 * Unified zero-accordion Machine detail surface shared by `SettingsMeshMachineDetail`,
 * `SettingsEnvironmentDetail`, and in-place `ConnectionsRouteScreen`.
 */
export function MeshMachineDetailContent(props: MeshMachineDetailContentProps) {
  const gt = useGT();
  const resolve = useMessages();
  const registry = useContext(RegistryContext);
  const { view, commands, instanceId, environmentId, inSheet, onPairAgain, onForgotten } = props;

  const connections = useRemoteConnections();
  const { topology, list, nameOf } = useMeshTopologyData(view.status);
  const forgetMessages = useForgetOutcomeMessage();

  const forget = useAtomCommand(forgetMachine, "mesh forget");
  const forgetPaired = useAtomCommand(forgetPairedMachine, "mesh forget paired machine");
  const retry = useAtomCommand(retryMachine, "mesh retry");
  const retryPaired = useAtomCommand(retryPairedMachine, "mesh retry paired machine");
  const setEnabled = useAtomCommand(setMachineEnabled, "mesh machine switch");
  const handOver = useAtomCommand(handOverMachine, "mesh hand over");

  const [outcomeNotice, setOutcomeNotice] = useState<string | null>(null);
  const [outcomeError, setOutcomeError] = useState<string | null>(null);
  const [legacyForgetting, setLegacyForgetting] = useState(false);

  const isInstanceKeyed = instanceId !== undefined;
  const { node, deletingRetired, legacyEnvironment, resolvedEnvironmentId } =
    resolveMachineDetailTarget({
      ...(instanceId === undefined ? {} : { instanceId }),
      ...(environmentId === undefined ? {} : { environmentId }),
      topology,
      retired: list.retired,
      connectedEnvironments: connections.connectedEnvironments,
    });

  const busy = commands.busy !== null;
  const online = view.status?.state === "online";

  const handleForgetNode = (target: MobileMachineNode) => {
    setOutcomeNotice(null);
    setOutcomeError(null);
    const startEpoch = currentFlowEpoch();
    const { row } = target;
    const state = row.state;
    if (state.kind === "registered") {
      void commands.run("forget", () =>
        confirmForgetMachine({ environmentId: state.environmentId, label: row.name }, () => {
          void commands.run("forget", async () => {
            const outcome = await settled(
              forget({ instanceId: row.instanceId, environmentId: state.environmentId }),
            );
            const message = forgetMessages.registered(row.name, outcome);
            if (outcome === "forgotten") {
              onForgotten(message, startEpoch);
            } else {
              setOutcomeNotice(message);
            }
          });
        }),
      );
      return;
    }
    confirmForgetUnregistered(row.name, () => {
      void commands.run("forget", async () => {
        const outcome = await settled(forgetPaired(row.instanceId));
        const message = forgetMessages.unregistered(row.name, outcome);
        if (outcome === "nowRegistered") {
          setOutcomeNotice(message);
        } else {
          onForgotten(message, startEpoch);
        }
      });
    });
  };

  const handleForgetLegacy = (env: ConnectedEnvironmentSummary) => {
    if (legacyForgetting) return;
    setOutcomeNotice(null);
    setOutcomeError(null);
    setLegacyForgetting(true);
    const startEpoch = currentFlowEpoch();
    connections.onRemoveEnvironmentPress(env.environmentId, {
      onOutcome: (outcome: RemoveEnvironmentPressOutcome, notice: string | null) => {
        setLegacyForgetting(false);
        if (outcome === "forgotten") {
          onForgotten(gt`${{ machine: env.environmentLabel }} was forgotten.`, startEpoch);
        } else if (outcome === "failed") {
          setOutcomeError(notice ?? gt`Couldn't forget the machine. Try again.`);
        } else if (outcome === "takenOver" || outcome === "moved" || outcome === "changed") {
          setOutcomeNotice(notice);
        }
      },
    });
  };

  // Notices always render ABOVE the deleting/unavailable guard so mid-Forget errors stay visible.
  const notices = (
    <>
      <ProblemNotice problem={commands.problem} onDismiss={commands.dismiss} />
      {outcomeError ? (
        <Notice
          tone="danger"
          icon="exclamationmark.triangle"
          message={outcomeError}
          onDismiss={() => setOutcomeError(null)}
        />
      ) : null}
      {outcomeNotice ? (
        <Notice message={outcomeNotice} onDismiss={() => setOutcomeNotice(null)} />
      ) : null}
    </>
  );

  if (deletingRetired !== undefined) {
    return (
      <View className="gap-5">
        {notices}
        <Text className="px-1 text-base text-foreground-muted">
          {gt`Deleting what this device kept for ${{ machine: deletingRetired.machineName }}…`}
        </Text>
      </View>
    );
  }

  if (node === undefined && legacyEnvironment === undefined) {
    return (
      <View className="gap-5">
        {notices}
        <Text className="px-1 text-base text-foreground-muted">
          {isInstanceKeyed
            ? gt`This machine is no longer saved on this device.`
            : gt`This environment is no longer saved on this device.`}
        </Text>
      </View>
    );
  }

  // Case A: Mesh-backed node (registered or unregistered)
  if (node !== undefined) {
    const { row, summary, skew } = node;
    const state = row.state;
    const canRetryRegistered = state.kind === "registered" && state.enabled && row.paired !== false;
    const canRetryPending =
      state.kind === "denied" || state.kind === "older" || state.kind === "waiting";
    const canPairAgain = canOfferPairAgain(node);
    const canShowHandOver = state.kind === "waiting" && state.holder !== null && canHandOver(state);
    const showServerUpdate =
      online &&
      state.kind === "registered" &&
      state.enabled &&
      row.paired !== false &&
      skew?.behind === "server";

    return (
      <View className="gap-6">
        {notices}

        <SettingsSection title={gt`Connection`}>
          <View className="gap-2 px-4 py-3.5">
            <View className="flex-row items-start justify-between gap-3">
              <View className="min-w-0 flex-1 flex-row items-start gap-2.5">
                <View className="pt-0.5">
                  <MachineIcon
                    {...node.look}
                    size={32}
                    tintColorClassName="accent-foreground-muted"
                  />
                </View>
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text className="text-base font-noli-semibold text-foreground">{row.name}</Text>
                  <Text
                    className={
                      node.mapZone === "lan" ||
                      node.mapZone === "remote" ||
                      node.mapZone === "live_unknown"
                        ? "text-sm text-success"
                        : node.mapZone === "attention"
                          ? "text-sm text-warning-foreground"
                          : "text-sm text-foreground-muted"
                    }
                  >
                    {node.connectionLabel}
                  </Text>
                  {node.transportCopy ? (
                    <Text className="text-sm text-foreground-muted">{node.transportCopy}</Text>
                  ) : null}
                  {node.detail ? (
                    <Text className="pt-1 text-xs text-foreground-muted">{node.detail}</Text>
                  ) : null}
                </View>
              </View>
              {state.kind === "registered" ? (
                <ThemedSwitch
                  accessibilityLabel={gt`Connect to ${{ machine: row.name }}`}
                  disabled={busy}
                  value={state.enabled}
                  onValueChange={(enabled) =>
                    void commands.run("switch", () =>
                      settled(setEnabled({ environmentId: state.environmentId, enabled })),
                    )
                  }
                />
              ) : null}
            </View>

            {showServerUpdate ? (
              <ServerUpdate
                environmentId={state.environmentId}
                instanceId={row.instanceId}
                refusedVersion={skew.serverVersion}
                machine={row.name}
                commands={commands}
              />
            ) : null}
          </View>

          {resolvedEnvironmentId !== null ? (
            <RegisteredConnectionExtras
              environmentId={resolvedEnvironmentId}
              environment={summary}
              inSheet={Boolean(inSheet)}
            />
          ) : null}

          {canRetryRegistered ? (
            <ListActionRow
              icon="arrow.clockwise"
              label={gt`Retry`}
              loading={commands.busy === "retry"}
              disabled={busy}
              onPress={() =>
                void commands.run("retry", async () => {
                  await settled(retry(state.environmentId));
                  if (skew !== undefined) {
                    registry.refresh(
                      serverUpdateAtom(state.environmentId, row.instanceId, skew.serverVersion),
                    );
                  }
                })
              }
            />
          ) : null}

          {canRetryPending ? (
            <ListActionRow
              icon="arrow.clockwise"
              label={gt`Retry`}
              loading={commands.busy === "retry"}
              disabled={busy}
              onPress={() => void commands.run("retry", () => settled(retryPaired(row.instanceId)))}
            />
          ) : null}

          {canPairAgain ? (
            <ListActionRow
              icon="arrow.triangle.2.circlepath"
              label={gt`Pair again`}
              disabled={busy}
              onPress={() => onPairAgain(row.instanceId)}
            />
          ) : null}

          {canShowHandOver ? (
            <ListActionRow
              icon="arrow.triangle.2.circlepath"
              label={gt`Use the older record's data`}
              loading={commands.busy === "handOver"}
              disabled={busy}
              onPress={() => {
                const holderRecord = state.holder;
                if (holderRecord === null) return;
                const claim = {
                  instanceId: row.instanceId,
                  holderInstanceId: holderRecord.instanceId,
                  environmentId: holderRecord.environmentId,
                };
                const holderName =
                  nameOf(holderRecord.instanceId) ??
                  `${holderRecord.label} (${holderRecord.instanceId.slice(0, 8)})`;
                confirmHandOver(
                  row.name,
                  holderName,
                  () => void commands.run("handOver", () => settled(handOver(claim))),
                );
              }}
            />
          ) : null}
        </SettingsSection>

        {resolvedEnvironmentId !== null ? (
          <RegisteredMachineSections
            environmentId={resolvedEnvironmentId}
            environment={summary}
            fallbackLabel={row.name}
          />
        ) : null}

        <Button
          tone="danger"
          fullWidth
          label={gt`Forget ${{ machine: row.name }}`}
          loading={commands.busy === "forget"}
          disabled={busy}
          onPress={() => handleForgetNode(node)}
        />
      </View>
    );
  }

  // Case B: Legacy environment-keyed fallback (e.g., opened from Maintenance while status === null)
  const env = legacyEnvironment!;
  const legacyStatusText =
    !env.isEnabled && env.connectionState !== "unsupported"
      ? gt({ context: "environment is switched off" })`Off`
      : environmentStatusText(
          {
            phase: env.connectionState,
            error: env.connectionError,
            ...(env.i18nConnectionError === undefined
              ? {}
              : { i18nError: env.i18nConnectionError }),
            traceId: env.connectionErrorTraceId,
          },
          resolve,
        );

  return (
    <View className="gap-6">
      {notices}

      <SettingsSection title={gt`Connection`}>
        <LegacyEnvironmentHeader
          environment={env}
          statusText={legacyStatusText}
          onSetEnabled={connections.onSetEnvironmentEnabled}
        />
        <RegisteredConnectionExtras
          environmentId={env.environmentId}
          environment={env}
          inSheet={Boolean(inSheet)}
        />
        <ListActionRow
          icon="arrow.clockwise"
          label={gt`Retry`}
          onPress={() => connections.onReconnectEnvironment(env.environmentId)}
        />
      </SettingsSection>

      <RegisteredMachineSections
        environmentId={env.environmentId}
        environment={env}
        fallbackLabel={env.environmentLabel}
      />

      <Button
        tone="danger"
        fullWidth
        label={gt`Forget ${{ machine: env.environmentLabel }}`}
        loading={legacyForgetting}
        disabled={busy || legacyForgetting}
        onPress={() => handleForgetLegacy(env)}
      />
    </View>
  );
}

function LegacyEnvironmentHeader(props: {
  readonly environment: ConnectedEnvironmentSummary;
  readonly statusText: string;
  readonly onSetEnabled: (environmentId: EnvironmentId, enabled: boolean) => void;
}) {
  const gt = useGT();
  const config = useAtomValue(serverEnvironment.configValueAtom(props.environment.environmentId));
  return (
    <View className="flex-row items-start justify-between gap-3 px-4 py-3.5">
      <View className="min-w-0 flex-1 flex-row items-start gap-2.5">
        <View className="pt-0.5">
          <MachineIcon
            icon={resolveMachineIcon(config)}
            badge={resolveMachineBadge(config)}
            size={32}
            tintColorClassName="accent-foreground-muted"
          />
        </View>
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-base font-noli-semibold text-foreground">
            {props.environment.environmentLabel}
          </Text>
          <Text
            className={
              props.environment.connectionState === "connected"
                ? "text-sm text-success"
                : "text-sm text-foreground-muted"
            }
          >
            {props.statusText}
          </Text>
        </View>
      </View>
      <ThemedSwitch
        accessibilityLabel={gt`Connect to ${{ machine: props.environment.environmentLabel }}`}
        value={props.environment.isEnabled}
        onValueChange={(enabled) => props.onSetEnabled(props.environment.environmentId, enabled)}
      />
    </View>
  );
}

/**
 * Gated child mounted ONLY when `resolvedEnvironmentId !== null` so all EnvironmentId-requiring
 * hooks remain unconditional (React Compiler safe). Renders inline diagnosis, trace ID, stall
 * notice, Pin switch, and Labs-gated Friends link.
 */
function RegisteredConnectionExtras(props: {
  readonly environmentId: EnvironmentId;
  readonly environment: ConnectedEnvironmentSummary | undefined;
  readonly inSheet: boolean;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const navigation = useNavigation();
  const connections = useRemoteConnections();
  const config = useAtomValue(serverEnvironment.configValueAtom(props.environmentId));
  const presentation = useAtomValue(environmentPresentations.presentationAtom(props.environmentId));
  const preferences = useAtomValue(mobilePreferencesAtom);
  const friendsEnabledInLabs =
    AsyncResult.isSuccess(preferences) && preferences.value.friendsEnabled === true;
  const canRead = useEnvironmentScope(props.environmentId, AuthOrchestrationReadScope);
  const { diagnosis, state: connectionState } = useConnectionDiagnosis(
    props.environmentId,
    presentation,
  );

  const env = props.environment;
  const look = { icon: resolveMachineIcon(config), badge: resolveMachineBadge(config) };
  const connected = env?.isEnabled === true && env.connectionState === "connected";
  const unsupported = env?.connectionState === "unsupported";
  const enabled = env?.isEnabled === true && !unsupported;
  const traceId = enabled ? (env?.connectionErrorTraceId ?? null) : null;
  const hasFailure = enabled && env?.connectionError !== null;
  const freeze =
    enabled && env
      ? hostFreezeNotice(env.environmentLabel, config?.lastEventLoopStall, resolve)
      : null;

  return (
    <>
      {traceId || freeze || diagnosis ? (
        <View className="gap-3 border-t border-border-subtle px-4 py-3">
          {traceId ? (
            <View className="flex-row flex-wrap items-center gap-2">
              <Text className="text-xs text-foreground-muted">{gt`Trace ID`}</Text>
              <ConnectionTraceId
                traceId={traceId}
                tone={hasFailure ? "danger" : "muted"}
                activation="longPress"
              />
            </View>
          ) : null}
          {freeze ? (
            <Text className="text-xs text-warning-foreground">
              {`${freeze.title}. ${freeze.description}`}
            </Text>
          ) : null}
          {diagnosis ? (
            <View className="gap-2">
              <Text className="text-xs font-noli-medium text-danger-foreground">
                {diagnosis.headline}
              </Text>
              {connectionState.attempt > 0 ? (
                <View className="flex-row flex-wrap items-center gap-2">
                  <Text className="text-xs text-foreground-muted">{gt`Retrying`}</Text>
                  <Text className="font-chrome text-chrome-xs text-foreground-muted">
                    {gt`Attempt ${{ attempt: connectionState.attempt }}`}
                  </Text>
                </View>
              ) : null}
              <ConnectionDiagnosisDetails
                hostLabel={env?.environmentLabel ?? presentation?.entry.target.label ?? ""}
                diagnosis={diagnosis}
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {env ? (
        <SettingsSwitchRow
          icon="pin"
          label={gt({ context: "verb, keep the environment at the top" })`Pin`}
          subtitle={gt`Pinned environments come first in environment pickers.`}
          value={env.isPinned}
          onValueChange={(pinned) =>
            void connections.onSetEnvironmentPinned(props.environmentId, pinned)
          }
        />
      ) : null}

      {!props.inSheet && config?.environment.capabilities.machineIcons === true ? (
        <SettingsRow
          leading={<MachineIcon {...look} size={24} tintColorClassName="accent-icon" />}
          label={gt`Icon`}
          value={machineLookLabel(look, resolve)}
          onPress={() =>
            navigation.navigate("SettingsMachineIcon", { environmentId: props.environmentId })
          }
        />
      ) : null}

      {friendsEnabledInLabs &&
      !props.inSheet &&
      connected &&
      canRead &&
      config?.environment.capabilities.friends === true ? (
        <SettingsRow
          icon="person.2"
          label={gt`Friends`}
          onPress={() => navigation.navigate("Friends", { environmentId: props.environmentId })}
        />
      ) : null}
    </>
  );
}

/**
 * Gated child mounted ONLY when `resolvedEnvironmentId !== null` rendering Linked environments,
 * inline Pull request routing (even when disconnected), Noli version/policy, and Providers.
 */
function RegisteredMachineSections(props: {
  readonly environmentId: EnvironmentId;
  readonly environment: ConnectedEnvironmentSummary | undefined;
  readonly fallbackLabel: string;
}) {
  const gt = useGT();
  const config = useAtomValue(serverEnvironment.configValueAtom(props.environmentId));
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders);
  const canRead = useEnvironmentScope(props.environmentId, AuthOrchestrationReadScope);
  const [pending, setPending] = useState<string | null>(null);
  const pendingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const connected =
    props.environment?.isEnabled === true && props.environment.connectionState === "connected";
  const busy = !connected || pending !== null;
  const version = config?.environment.serverVersion;
  const managedPolicy = config?.managedPolicy;
  const supportUrl = managedPolicy?.supportUrl;

  async function run(label: string, action: () => Promise<void>) {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(label);
    setError(null);
    setNotice(null);
    const result = await settlePromise(action);
    pendingRef.current = false;
    setPending(null);
    if (AsyncResult.isFailure(result)) {
      const cause = squashAtomCommandFailure(result);
      setError(
        cause instanceof Error
          ? (errorDisplayMessage(cause, m) ?? cause.message)
          : gt`The action could not be completed. Try again.`,
      );
    }
  }

  return (
    <>
      {connected ? (
        <LinkedEnvironmentsSection
          environmentId={props.environmentId}
          environmentLabel={props.environment?.environmentLabel ?? props.fallbackLabel}
        />
      ) : null}

      <MachinePullRequestRoutingSection environmentId={props.environmentId} />

      {!connected ? (
        <Text className="px-2 text-sm text-foreground-muted">
          <T>Connect this environment to manage it.</T>
        </Text>
      ) : null}

      {error ? (
        <Text selectable className="px-2 text-sm text-danger-foreground">
          {error}
        </Text>
      ) : null}
      {notice ? <Text className="px-2 text-sm text-foreground-muted">{notice}</Text> : null}

      {config ? (
        <>
          <SettingsSection title="Noli">
            <View className="gap-1 p-4">
              <Text className="text-base text-foreground">
                <T>
                  Version <Var>{version}</Var>
                </T>
              </Text>
              {managedPolicy ? (
                <Text className="text-sm text-foreground-muted">
                  <T>
                    Managed by <Var>{managedPolicy.organization}</Var>
                  </T>
                </Text>
              ) : null}
            </View>
            {supportUrl ? (
              <ListActionRow
                icon="questionmark.bubble"
                label={gt`Get help from ${{ organization: managedPolicy.organization }}`}
                onPress={() => void tryOpenExternalUrl(supportUrl)}
              />
            ) : null}
          </SettingsSection>

          <SettingsSection title={gt`Providers`}>
            <ListActionRow
              icon="arrow.clockwise"
              label={gt`Refresh providers`}
              disabled={busy || !canRead}
              loading={pending === "refresh"}
              onPress={() => {
                if (busy || !canRead) return;
                void run("refresh", async () => {
                  if (!readEnvironmentScope(props.environmentId, AuthOrchestrationReadScope)) {
                    return;
                  }
                  const result = await refreshProviders({
                    environmentId: props.environmentId,
                    input: { refreshModels: true, reloadSecrets: true },
                  });
                  if (AsyncResult.isFailure(result)) throw squashAtomCommandFailure(result);
                  setNotice(gt`Provider status refreshed.`);
                });
              }}
            />
            {config.providers
              .filter((provider) => provider.enabled)
              .map((provider) => (
                <View key={provider.instanceId} className="gap-1 p-4">
                  <View className="flex-row items-center gap-2">
                    <ProviderIcon
                      displayName={provider.displayName}
                      provider={provider.driver}
                      iconUrl={provider.iconUrl}
                      size={18}
                    />
                    <Text className="min-w-0 flex-1 text-base font-noli-medium text-foreground">
                      {provider.displayName ?? provider.driver}
                    </Text>
                  </View>
                  <View className="flex-row flex-wrap items-center gap-2">
                    <Text className="font-chrome text-chrome-xs text-foreground-muted">
                      {provider.installed
                        ? (provider.version ?? gt`Version unknown`)
                        : gt`Not installed`}
                    </Text>
                    {provider.versionAdvisory?.latestVersion ? (
                      <Text className="font-chrome text-chrome-xs text-warning-foreground">
                        {gt`Latest ${{ latest: provider.versionAdvisory.latestVersion }}`}
                      </Text>
                    ) : null}
                  </View>
                  {provider.updateState && provider.updateState.status !== "idle" ? (
                    <Text
                      selectable
                      className={
                        provider.updateState.status === "failed"
                          ? "text-sm text-danger-foreground"
                          : "text-sm text-foreground-muted"
                      }
                    >
                      {provider.updateState.message ??
                        {
                          queued: gt`Update queued`,
                          running: gt`Update running`,
                          succeeded: gt`Update succeeded`,
                          failed: gt`Update failed`,
                          unchanged: gt`Update unchanged`,
                        }[provider.updateState.status]}
                    </Text>
                  ) : null}
                  {provider.compatibilityAdvisory?.message ? (
                    <Text selectable className="text-sm text-foreground-muted">
                      {provider.compatibilityAdvisory.message}
                    </Text>
                  ) : null}
                  {provider.unavailableReason || provider.message ? (
                    <Text selectable className="text-sm text-foreground-muted">
                      {provider.unavailableReason ?? provider.message}
                    </Text>
                  ) : null}
                </View>
              ))}
          </SettingsSection>
        </>
      ) : null}
    </>
  );
}

/** Inline Pull request routing choices (zero accordions), available for any catalog entry even while disconnected. */
function MachinePullRequestRoutingSection(props: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const resolve = useMessages();
  const catalog = useAtomValue(environmentCatalog.catalogValueAtom);
  const permissions = useAtomValue(environmentCatalog.pullRequestRoutingPermissionsValueAtom);
  const update = useAtomCommand(environmentCatalog.setPullRequestRoutingPermission);
  const [saving, setSaving] = useState(false);

  const entry = catalog.entries.get(props.environmentId);
  if (entry === undefined) return null;

  const selected = pullRequestRoutingPermissionFor(entry, permissions);
  const disabled = !catalog.isReady || saving || pullRequestRoutingConnectionKey(entry) === null;

  return (
    <SettingsSection
      title={gt`Pull request routing`}
      footer={gt`Choose environments you trust to share PR data and use each other's source control access. Enable both environments. This applies only to this client.`}
    >
      {PR_ROUTING_OPTIONS.map((option, index) => (
        <ListChoiceRow
          key={option.value}
          label={resolve(option.label)}
          description={resolve(option.description)}
          selected={selected === option.value}
          separated={index > 0}
          disabled={disabled}
          onPress={() => {
            setSaving(true);
            void update({ environmentId: props.environmentId, permission: option.value }).then(
              (result) => {
                setSaving(false);
                if (result._tag === "Failure") {
                  Dialog.alert(
                    gt`Could not save pull request routing permission`,
                    gt`Try again before leaving this screen.`,
                  );
                }
              },
            );
          }}
        />
      ))}
    </SettingsSection>
  );
}
