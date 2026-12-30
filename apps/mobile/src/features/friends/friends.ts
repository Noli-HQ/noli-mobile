import type { GuestShareId } from "@noli/contracts/baseSchemas";
import {
  canShareThreadLineage,
  type FriendDelivery,
  type FriendsAction,
  type FriendsState,
} from "@noli/contracts/friends";
import type { ThreadGuestMessage, ThreadGuestShare } from "@noli/contracts/guestShare";
import type { OrchestrationV2AppThread } from "@noli/contracts/orchestrationV2";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";

export type Connection = FriendsState["connections"][number];
export type Friend = FriendsState["friends"][number];
export type SharedThread = Pick<
  OrchestrationV2AppThread,
  "id" | "title" | "lineage" | "archivedAt" | "deletedAt" | "handoff" | "guestShare"
>;

export type FriendsSheetGate = "loading" | "dismiss" | "allow";

/** Gates FriendsSheet so restored or deep-linked routes render nothing and dismiss when Labs is off. */
export function friendsSheetGate(
  preferences: AsyncResult.AsyncResult<{ readonly friendsEnabled?: boolean }, unknown>,
): FriendsSheetGate {
  if (AsyncResult.isInitial(preferences)) return "loading";
  if (AsyncResult.isSuccess(preferences) && preferences.value.friendsEnabled === true) {
    return "allow";
  }
  return "dismiss";
}

export function canWatchFriends(
  connected: boolean,
  supported: boolean | undefined,
  readable: boolean,
) {
  return connected && supported === true && readable;
}

export function canInvite(state: FriendsState) {
  return (
    state.allowed &&
    state.manage &&
    state.enabled &&
    state.entrance.state === "on" &&
    Boolean(state.entrance.address)
  );
}

export function canRenew(state: FriendsState, friend: Friend) {
  return (
    friend.joinedAt === null &&
    canInvite(state) &&
    !(state.mesh?.remote ?? state.offlineAccess?.remote ?? []).some(
      (r) => r.friendId === friend.id && (r.status === "checking" || r.status === "failed"),
    )
  );
}

export function canShare(state: FriendsState, thread: SharedThread) {
  return (
    canInvite(state) &&
    canShareThreadLineage(thread.lineage) &&
    thread.archivedAt === null &&
    thread.deletedAt === null &&
    thread.handoff?.state !== "departing" &&
    thread.handoff?.state !== "departed" &&
    !thread.guestShare &&
    !state.shares.some((s) => s.threadId === thread.id)
  );
}

export const canShareWith = (state: FriendsState, friend: Friend) =>
  !!friend.name &&
  friend.joinedAt !== null &&
  !friend.unpaired &&
  !state.mesh?.disabled.some((r) => r.friendId === friend.id && r.machine === state.mesh?.key);

export function sharedListing(owner: Connection, shareId: GuestShareId) {
  if (owner.status !== "online" && owner.status !== "offline") return;
  if (
    owner.deliveries?.some(
      (d) =>
        d.shareId === shareId &&
        d.id === "leave" &&
        (d.status === "pending" || d.status === "waiting"),
    )
  )
    return;
  return owner.threads.find((t) => t.shareId === shareId);
}

// A confirmed Leave can hide a listing before the host replies. Never expose
// a cached transcript while waiting, or treat the lost listing as a success.
export function readerAccess(
  owner: Connection | undefined,
  shareId: GuestShareId,
  leaving: boolean,
) {
  const listing = owner && sharedListing(owner, shareId);
  if (owner && listing) return { owner, listing };
  return leaving ? "leaving" : "revoked";
}

export function outstandingDeliveries(
  shareId: GuestShareId,
  deliveries: readonly FriendDelivery[],
  messages: readonly ThreadGuestMessage[],
) {
  return deliveries.filter(
    (delivery) =>
      delivery.shareId === shareId &&
      delivery.id !== "leave" &&
      !messages.some((message) => message.id === shareId + ":" + delivery.id),
  );
}

/** The phone can manage a configured gateway. Joining and forgetting require a local session. */
export type MobileFriendAction = Extract<
  FriendsAction,
  {
    type:
      | "share"
      | "seen"
      | "remove"
      | "renew"
      | "stop"
      | "stopAll"
      | "send"
      | "dismiss"
      | "leave"
      | "opened"
      | "retry"
      | "discard"
      | "suggest";
  }
>;

export function canAct(
  state: FriendsState | null,
  action: MobileFriendAction,
  operate: boolean,
  settingsWrite: boolean,
  thread?: SharedThread | null,
): boolean {
  if (!state?.allowed || !operate) return false;
  switch (action.type) {
    case "share":
      return (
        settingsWrite &&
        !!thread &&
        thread.id === action.threadId &&
        canShare(state, thread) &&
        (action.secret !== undefined ||
          state.friends.some((f) => f.id === action.friendId && canShareWith(state, f)))
      );
    case "renew":
    case "seen":
    case "remove":
      return (
        settingsWrite &&
        state.manage &&
        state.friends.some(
          (f) => f.id === action.friendId && (action.type !== "renew" || canRenew(state, f)),
        )
      );
    case "send":
    case "dismiss":
      return (
        thread?.id === action.threadId &&
        !!thread.guestShare?.friendId &&
        thread.guestShare.id === action.shareId &&
        thread.guestShare.messages.some(
          (m) => m.id === action.guestMessageId && m.status === "pending",
        )
      );
    case "stop":
      return (
        (thread?.id === action.threadId &&
          !!thread.guestShare?.friendId &&
          thread.guestShare.id === action.shareId) ||
        state.shares.some((s) => s.threadId === action.threadId && s.shareId === action.shareId)
      );
    case "stopAll":
      return (state.mesh?.hosted ?? state.hosted ?? state.shares.length) > 0;
    case "discard":
    case "retry":
      return state.connections.some(
        (c) =>
          c.address === action.address &&
          c.deliveries?.some(
            (d) =>
              d.id === action.id &&
              d.shareId === action.shareId &&
              (d.status === "failed" || (action.type === "discard" && d.status === "unsent")),
          ),
      );
    case "opened":
    case "leave":
    case "suggest": {
      const owner = state.connections.find((c) => c.address === action.address);
      const thread = owner && sharedListing(owner, action.shareId);
      return (
        !!thread &&
        (action.type !== "suggest" || (owner?.status === "online" && !thread.unavailable))
      );
    }
  }
}

/** Reveal invisible controls before the owner decides what the agent will receive. */
export function visibleText(text: string) {
  return text.replace(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}]/gu, (c) =>
    c === "\n" || c === "\t"
      ? c
      : "⟦U+" + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0") + "⟧",
  );
}

export function reviewText(text: string, expanded: boolean) {
  const body = visibleText(text);
  const lines = body.split("\n", 6);
  const collapsed = !expanded && (body.length > 480 || lines.length > 5);
  return { collapsed, body: collapsed ? lines.slice(0, 5).join("\n").slice(0, 480) + "…" : body };
}

export function friendShare(share?: ThreadGuestShare | null) {
  return share?.friendId ? share : null;
}

/** Prefix the name so even a clipped row disambiguates two people. The public friend id
 * is independent of the invitation secret. Extend a colliding prefix deterministically. */
export function friendLabel(id: string, name: string, friends: readonly Friend[]) {
  const key = id.replaceAll("-", "");
  let width = 8;
  while (
    width < key.length &&
    friends.some(
      (other) => other.id !== id && other.id.replaceAll("-", "").startsWith(key.slice(0, width)),
    )
  )
    width++;
  return "#" + key.slice(0, width) + " " + visibleText(name);
}

interface ReaderStatus<T> {
  readonly view: T | null;
  readonly disconnected: boolean;
  readonly failed: boolean;
}

/**
 * Refresh replaces the Friends stream. A new attempt that starts offline has no
 * projection of its own yet. Keep this reader's last loaded one through that gap,
 * never across a terminal failure, an unmount or a different source atom.
 */
export function createReaderAtom<
  T extends { readonly error: unknown; readonly thread: { readonly projection: unknown } },
  E,
>(source: Atom.Atom<AsyncResult.AsyncResult<T, E>>) {
  return Atom.readable(
    (get): ReaderStatus<T> => {
      const live = get(source);
      if (live._tag === "Failure") {
        return { view: null, disconnected: false, failed: true };
      }
      const next = live._tag === "Success" ? live.value : null;
      if (next?.thread.projection != null) {
        return { view: next, disconnected: next.error != null, failed: false };
      }
      const kept = Option.getOrNull(get.self<ReaderStatus<T>>())?.view ?? null;
      return { view: kept, disconnected: kept !== null || next?.error != null, failed: false };
    },
    (refresh) => refresh(source),
  ).pipe(Atom.setIdleTTL(0), Atom.withLabel("friends:shared-reader"));
}

export function isReadReceipt(action: MobileFriendAction) {
  return action.type === "opened";
}
