import { useAtomValue } from "@effect/atom-react";
import { fromBase64 } from "@exodus/bytes/base64.js";
import { createFriendsAtoms } from "@noli/client-runtime/state/friends";
import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthSettingsWriteScope,
} from "@noli/contracts/auth";
import type { EnvironmentId } from "@noli/contracts/baseSchemas";
import type { FriendsState } from "@noli/contracts/friends";
import { useIsFocused } from "@react-navigation/native";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Option from "effect/Option";
import { useGT } from "gt-react-native";
import { useEffect, useRef, useState } from "react";

import { connectionAtomRuntime } from "../connection/runtime";
import {
  canAct,
  canWatchFriends,
  isReadReceipt,
  type MobileFriendAction,
} from "../features/friends/friends";
import { useAppForeground } from "../lib/appState";
import { isForegroundHandoffActive } from "../lib/foreground-handoff";
import { appAtomRegistry } from "./atom-registry";
import { mobilePreferencesAtom } from "./preferences";
import { environmentPresentations } from "./presentation";
import { useEnvironmentQuery } from "./query";
import { serverEnvironment } from "./server";
import { readEnvironmentScope, useEnvironmentScope } from "./session";
import { environmentThreads } from "./threads";
import { useAtomCommand } from "./use-atom-command";

export const friends = createFriendsAtoms(
  connectionAtomRuntime,
  (encoded) => fromBase64(encoded),
  (id) =>
    appAtomRegistry.get(serverEnvironment.configValueAtom(id))?.environment.capabilities
      .friendsMesh === true,
);

export function useFriendHost(environmentId: EnvironmentId) {
  const active = useAppForeground() || isForegroundHandoffActive();
  const focused = useIsFocused();
  const preferences = useAtomValue(mobilePreferencesAtom);
  const friendsEnabledInLabs =
    AsyncResult.isSuccess(preferences) && preferences.value.friendsEnabled === true;
  const connected =
    useAtomValue(environmentPresentations.connectionPhaseAtom(environmentId)) === "connected";
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const readable = useEnvironmentScope(environmentId, AuthOrchestrationReadScope);
  const permitted = useAtomValue(friends.action.permissionAtom(environmentId));
  const settingsWrite = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const watch =
    friendsEnabledInLabs &&
    active &&
    focused &&
    canWatchFriends(connected, config?.environment.capabilities.friends, readable);
  const query = useEnvironmentQuery(watch ? friends.watch(environmentId) : null);
  const state = !query.failure ? query.data : null;
  const operate = watch && permitted && state?.allowed === true;
  return {
    watch,
    label: config?.environment.label,
    state,
    operate,
    manage: operate && settingsWrite && state?.manage === true,
    failed: query.failure !== null,
    retry: query.refresh,
  };
}

// Re-check the host after a confirmation or a file picker. A new session can have
// narrower permissions, and a suggestion or its entire share may have disappeared.
function allowedNow(
  environmentId: EnvironmentId,
  input: MobileFriendAction,
  verify?: (state: FriendsState) => boolean,
) {
  const preferences = appAtomRegistry.get(mobilePreferencesAtom);
  if (!AsyncResult.isSuccess(preferences) || preferences.value.friendsEnabled !== true) {
    return false;
  }
  if (
    !canWatchFriends(
      appAtomRegistry.get(environmentPresentations.connectionPhaseAtom(environmentId)) ===
        "connected",
      appAtomRegistry.get(serverEnvironment.configValueAtom(environmentId))?.environment
        .capabilities.friends,
      readEnvironmentScope(environmentId, AuthOrchestrationReadScope),
    )
  )
    return false;
  const state = appAtomRegistry.get(friends.watch(environmentId));
  if (state._tag !== "Success" || (verify && !verify(state.value))) return false;
  const detail =
    "threadId" in input &&
    !(
      input.type === "stop" &&
      state.value.shares.some(
        (share) => share.threadId === input.threadId && share.shareId === input.shareId,
      )
    )
      ? appAtomRegistry.get(environmentThreads.stateAtom(environmentId, input.threadId))
      : null;
  const thread =
    detail?._tag === "Success" && detail.value.status === "live"
      ? Option.getOrNull(detail.value.data)?.thread
      : null;
  return canAct(
    state.value,
    input,
    readEnvironmentScope(environmentId, AuthOrchestrationOperateScope),
    readEnvironmentScope(environmentId, AuthSettingsWriteScope),
    thread,
  );
}

export function useFriendAction(environmentId: EnvironmentId) {
  const gt = useGT();
  const send = useAtomCommand(friends.action, { reportFailure: false, reportDefect: false });
  const pending = useRef(false);
  const mounted = useRef<EnvironmentId | null>(environmentId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // oxlint-disable-next-line noli/no-unreasoned-state-sync -- ignore a late confirmation or reply after its sheet closes
  useEffect(() => {
    mounted.current = environmentId;
    return () => {
      mounted.current = null;
    };
  }, [environmentId]);
  const act = async (input: MobileFriendAction, verify?: (state: FriendsState) => boolean) => {
    if (mounted.current !== environmentId) return false;
    // A passive read receipt must not block a leave action or surface a sharing failure.
    if (isReadReceipt(input)) {
      if (!allowedNow(environmentId, input, verify)) return false;
      return (await send({ environmentId, input }))._tag === "Success";
    }
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    setError(null);
    const result = allowedNow(environmentId, input, verify)
      ? await send({ environmentId, input })
      : null;
    pending.current = false;
    if (mounted.current !== environmentId) return false;
    setBusy(false);
    if (result?._tag === "Success") return true;
    setError(
      input.type === "suggest"
        ? gt`Couldn’t send your suggestion. Check the connection and file types, then try again.`
        : gt`Couldn’t update sharing. Check your access and try again.`,
    );
    return false;
  };
  return { act, busy, error };
}
