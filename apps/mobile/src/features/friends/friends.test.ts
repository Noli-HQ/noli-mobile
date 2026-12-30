import { GuestMessageId, GuestShareId, ThreadId } from "@noli/contracts/baseSchemas";
import type { FriendDelivery, FriendsState } from "@noli/contracts/friends";
import type { ThreadGuestMessage, ThreadGuestShare } from "@noli/contracts/guestShare";
import {
  applyThreadStreamItem,
  initialThreadStreamState,
} from "@noli/client-runtime/state/thread-stream";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { v2Projection } from "../../../../../packages/client-runtime/src/state/orchestrationV2TestFixtures";
import { describe, expect, it } from "vite-plus/test";

import { appendGuestPendingMessages } from "../threads/pending-thread-feed";
import {
  canAct,
  canInvite,
  canRenew,
  canShare,
  canWatchFriends,
  friendLabel,
  friendsSheetGate,
  isReadReceipt,
  createReaderAtom,
  friendShare,
  outstandingDeliveries,
  readerAccess,
  reviewText,
  sharedListing,
  type Connection,
  type Friend,
  type SharedThread,
} from "./friends";

const threadId = ThreadId.make("local");
const shareId = GuestShareId.make("share");
const other = GuestShareId.make("other");
const address = "studio.example.ts.net";
const time = "2026-11-01T18:55:00.000Z";
const friend: Friend = {
  id: "friend",
  name: "Jo",
  seen: true,
  joinedAt: 1,
  expiresAt: 2,
  invitedBy: null,
};
const connection: Connection = {
  name: "Alex",
  address,
  status: "online",
  opened: [],
  threads: [{ shareId, title: "Shared", updatedAt: time }],
};
const state: FriendsState = {
  allowed: true,
  manage: true,
  join: false,
  enabled: true,
  name: "Me",
  entrance: { state: "on", address },
  connected: 0,
  connections: [connection],
  friends: [friend],
  shares: [],
};
const thread: SharedThread = {
  id: threadId,
  title: "Draft",
  archivedAt: null,
  deletedAt: null,
  lineage: { rootThreadId: threadId, relationshipToParent: null, parentThreadId: null },
};
const message: ThreadGuestMessage = {
  id: GuestMessageId.make("share:m"),
  text: "Please check",
  submittedAt: time,
  status: "pending",
};
const share: ThreadGuestShare = {
  id: shareId,
  friendId: friend.id,
  host: "self",
  createdAt: time,
  expiresAt: time,
  guestName: friend.name,
  messages: [message],
};
const delivery: FriendDelivery = {
  shareId,
  id: "m",
  text: "Please check",
  files: [],
  title: "Title",
  status: "pending",
};

describe("Friends on a paired machine", () => {
  it("watches only readable connected machines which advertise Friends", () => {
    expect(canWatchFriends(true, true, true)).toBe(true);
    expect(canWatchFriends(false, true, true)).toBe(false);
    expect(canWatchFriends(true, undefined, true)).toBe(false);
    expect(canWatchFriends(true, false, true)).toBe(false);
    expect(canWatchFriends(true, true, false)).toBe(false);
  });
  it("requires fresh rights, management and an active address for an invitation", () => {
    const action = { type: "share", threadId, friendId: friend.id, id: "new" } as const;
    expect(canAct(state, action, true, true, thread)).toBe(true);
    expect(canAct(state, action, false, true, thread)).toBe(false);
    expect(canAct(state, action, true, false, thread)).toBe(false);
    expect(canAct({ ...state, manage: false }, action, true, true, thread)).toBe(false);
    expect(canAct({ ...state, allowed: false }, action, true, true, thread)).toBe(false);
    expect(canAct({ ...state, friends: [] }, action, true, true, thread)).toBe(false);
    expect(
      canAct({ ...state, friends: [{ ...friend, unpaired: true }] }, action, true, true, thread),
    ).toBe(false);
    expect(canInvite({ ...state, enabled: false })).toBe(false);
    expect(canInvite({ ...state, entrance: { state: "on" } })).toBe(false);
    expect(canInvite({ ...state, entrance: { state: "off", address } })).toBe(false);
  });
  it("never replaces a current share or exposes subagents and side chats", () => {
    expect(canShare(state, { ...thread, guestShare: share })).toBe(false);
    expect(canShare(state, { ...thread, lineage: { ...thread.lineage, sideChat: true } })).toBe(
      false,
    );
    expect(
      canShare(state, {
        ...thread,
        lineage: { ...thread.lineage, relationshipToParent: "subagent" },
      }),
    ).toBe(false);
  });
  it("revokes unused invitations even with the gateway off or the thread stopped", () => {
    const unused = { ...friend, joinedAt: null, name: null };
    const stopped = { ...state, friends: [unused] };
    const remove = { type: "remove", friendId: friend.id } as const;
    expect(canAct(stopped, remove, true, true)).toBe(true);
    expect(canAct({ ...stopped, enabled: false }, remove, true, true)).toBe(true);
    expect(canAct(stopped, remove, true, false)).toBe(false);
    expect(canRenew(stopped, unused)).toBe(true);
    expect(canRenew({ ...stopped, enabled: false }, unused)).toBe(false);
    expect(canRenew(state, friend)).toBe(false);
  });
  it("allows chat-only operators to review or stop exactly the current share", () => {
    const chat = { ...state, manage: false, friends: [], hosted: 1 };
    const local = { ...thread, guestShare: share };
    const send = { type: "send", threadId, shareId, guestMessageId: message.id } as const;
    expect(canAct(chat, send, true, false, local)).toBe(true);
    expect(canAct(chat, { ...send, type: "dismiss" }, true, false, local)).toBe(true);
    expect(canAct(chat, { type: "stop", threadId, shareId }, true, false, local)).toBe(true);
    expect(canAct(chat, { type: "stopAll" }, true, false)).toBe(true);
    expect(canAct(chat, { ...send, shareId: other }, true, false, local)).toBe(false);
    expect(
      canAct(chat, send, true, false, { ...local, guestShare: { ...share, messages: [] } }),
    ).toBe(false);
    expect(canAct(chat, send, false, false, local)).toBe(false);
    expect(canAct(null, send, true, false, local)).toBe(false);
  });
  it("shows only pending suggestions with the original share id, excluding legacy guests", () => {
    const guest = { ...share, friendId: undefined };
    expect(friendShare(guest)).toBeNull();
    const feed = appendGuestPendingMessages(
      [],
      friendShare({
        ...share,
        messages: [
          { ...message, id: GuestMessageId.make("sent"), status: "sent" },
          message,
          { ...message, id: GuestMessageId.make("dismissed"), status: "dismissed" },
        ],
      }),
    );
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({
      type: "guest-pending",
      guestName: friend.name,
      shareId,
      message,
    });
  });
  it("reveals direction controls and limits long suggestions until expanded", () => {
    expect(reviewText("ab\u202Ecd", false)).toEqual({ body: "ab⟦U+202E⟧cd", collapsed: false });
    expect(reviewText("a\nb\nc\nd\ne\nf", false).collapsed).toBe(true);
    const text = "a".repeat(481);
    expect(reviewText(text, false).collapsed).toBe(true);
    expect(reviewText(text, true)).toEqual({ body: text, collapsed: false });
  });
  it("rejects removed or leaving shares even after a picker returns", () => {
    const suggest = {
      type: "suggest",
      address,
      shareId,
      suggestion: { id: "id", text: "hello", files: [] },
    } as const;
    expect(canAct(state, suggest, true, false)).toBe(true);
    expect(canAct(state, { ...suggest, address: "other.example.ts.net" }, true, false)).toBe(false);
    expect(
      canAct(
        { ...state, connections: [{ ...connection, status: "offline" }] },
        suggest,
        true,
        false,
      ),
    ).toBe(false);
    expect(sharedListing({ ...connection, status: "offline" }, shareId)).toEqual(
      sharedListing(connection, shareId),
    );
    expect(sharedListing({ ...connection, status: "removed" }, shareId)).toBeUndefined();
    for (const status of ["pending", "waiting"] as const) {
      expect(
        sharedListing(
          { ...connection, deliveries: [{ ...delivery, id: "leave", status }] },
          shareId,
        ),
      ).toBeUndefined();
    }
  });
  it("waits for the Leave reply without retaining the transcript when the listing disappears first", () => {
    const leaving: Connection = {
      ...connection,
      deliveries: [{ ...delivery, id: "leave", status: "pending" }],
    };
    expect(readerAccess(leaving, shareId, true)).toBe("leaving");
    expect(readerAccess(undefined, shareId, true)).toBe("leaving");
    expect(readerAccess(leaving, shareId, false)).toBe("revoked");
    expect(readerAccess(undefined, shareId, false)).toBe("revoked");
    expect(readerAccess(connection, shareId, false)).toEqual({
      owner: connection,
      listing: connection.threads[0],
    });
  });
  it("deduplicates delivered suggestions and permits retry only for the right failed delivery", () => {
    const failed = { ...delivery, id: "failed", status: "failed" } as const;
    expect(
      outstandingDeliveries(
        shareId,
        [delivery, failed, { ...delivery, shareId: other }, { ...delivery, id: "leave" }],
        [message],
      ),
    ).toEqual([failed]);
    const host = { ...state, connections: [{ ...connection, deliveries: [failed, delivery] }] };
    const retry = { type: "retry", id: failed.id, address, shareId } as const;
    expect(canAct(host, retry, true, false)).toBe(true);
    expect(canAct(host, { ...retry, id: delivery.id }, true, false)).toBe(false);
    expect(canAct(host, { ...retry, shareId: other }, true, false)).toBe(false);
  });
});

describe("shared thread identity and connectivity", () => {
  it("puts distinct stable ids before two joined Sams even when their prefixes and join times match", () => {
    const first = { ...friend, id: "ae11967c-1c8a-4054-bf4a-dd5d554c555e", name: "Sam" };
    const second = { ...first, id: "ae11967c-2c8a-4054-bf4a-dd5d554c555e" };
    const label = friendLabel(first.id, first.name, [first, second]);
    expect(label).toBe("#ae11967c1 Sam");
    expect(friendLabel(first.id, first.name, [second, first])).toBe(label);
    expect(friendLabel(second.id, second.name, [first, second])).toBe("#ae11967c2 Sam");
  });
  it("keeps the same share through a fresh offline stream and forgets it on loss of access", () => {
    const registry = AtomRegistry.make();
    const thread = applyThreadStreamItem(initialThreadStreamState, {
      kind: "snapshot",
      snapshotSequence: 1,
      projection: v2Projection,
      historyCursor: "older",
      hasMoreHistory: true,
    });
    const offline = { _tag: "FriendsError", reason: "offline" };
    const loaded = { thread, error: null };
    type View = { thread: typeof thread; error: unknown };
    const stream = Atom.make<AsyncResult.AsyncResult<View, unknown>>(AsyncResult.success(loaded));
    const source = Atom.readable(
      (get) => get(stream),
      () => registry.set(stream, AsyncResult.initial(true)),
    );
    const reader = createReaderAtom(source);
    const release = registry.mount(reader);
    expect(registry.get(reader).view?.thread.projection).toBe(thread.projection);
    registry.set(stream, AsyncResult.success({ thread, error: offline }));
    expect(registry.get(reader).disconnected).toBe(true);
    registry.refresh(reader);
    expect(registry.get(reader).view?.thread.projection).toBe(thread.projection);
    const retry = AsyncResult.success({ thread: initialThreadStreamState, error: offline });
    registry.set(stream, retry);
    expect(registry.get(reader).view?.thread.historyCursor).toBe("older");
    expect(registry.get(reader).disconnected).toBe(true);
    expect(registry.get(createReaderAtom(Atom.make(retry))).view).toBeNull();
    registry.set(stream, AsyncResult.success(loaded));
    expect(registry.get(reader).disconnected).toBe(false);
    registry.set(stream, AsyncResult.failure(Cause.fail({ reason: "denied" })));
    expect(registry.get(reader)).toEqual({ view: null, disconnected: false, failed: true });
    registry.set(stream, retry);
    expect(registry.get(reader).view).toBeNull();
    release();
    registry.dispose();
  });
  it("only silences passive opened receipts, never interactive actions", () => {
    expect(isReadReceipt({ type: "opened", shareId, address })).toBe(true);
    expect(isReadReceipt({ type: "leave", shareId, address })).toBe(false);
    expect(
      isReadReceipt({
        type: "suggest",
        address,
        shareId,
        suggestion: { id: "id", text: "hello", files: [] },
      }),
    ).toBe(false);
  });

  it("handles custom public FQDNs and mixed *.ts.net + custom-domain connections uniformly", () => {
    const customAddress = "friends.example.com" as unknown as FriendsState["entrance"]["address"] &
      string;
    const teamAddress = "chat.team.example.org" as unknown as FriendsState["entrance"]["address"] &
      string;
    const customShareId = GuestShareId.make("custom-share");
    const customConnection: Connection = {
      name: "Dana",
      address: customAddress,
      status: "online",
      opened: [],
      threads: [{ shareId: customShareId, title: "Custom Domain Thread", updatedAt: time }],
    };
    const teamConnection: Connection = {
      name: "Lee",
      address: teamAddress,
      status: "online",
      opened: [],
      threads: [{ shareId: other, title: "Team Thread", updatedAt: time }],
    };
    const mixedState: FriendsState = {
      ...state,
      entrance: { state: "on", address: customAddress },
      connections: [connection, customConnection, teamConnection],
    };

    expect(canInvite(mixedState)).toBe(true);
    expect(canShare(mixedState, thread)).toBe(true);
    expect(
      canAct(
        mixedState,
        {
          type: "suggest",
          address: customAddress,
          shareId: customShareId,
          suggestion: { id: "s1", text: "Looks good", files: [] },
        },
        true,
        false,
      ),
    ).toBe(true);
    expect(
      canAct(
        mixedState,
        {
          type: "suggest",
          address,
          shareId,
          suggestion: { id: "s2", text: "Still works on ts.net", files: [] },
        },
        true,
        false,
      ),
    ).toBe(true);
    expect(sharedListing(customConnection, customShareId)?.title).toBe("Custom Domain Thread");
    expect(readerAccess(customConnection, customShareId, false)).toEqual({
      owner: customConnection,
      listing: customConnection.threads[0],
    });
    const failedCustom: FriendDelivery = {
      ...delivery,
      shareId: customShareId,
      id: "custom-failed",
      status: "failed",
    };
    expect(outstandingDeliveries(customShareId, [failedCustom], [])).toEqual([failedCustom]);
  });

  it("gates FriendsSheet on Labs preference: loading waits, disabled/unset/failed dismisses, enabled allows", () => {
    expect(friendsSheetGate(AsyncResult.initial())).toBe("loading");
    expect(friendsSheetGate(AsyncResult.success({}))).toBe("dismiss");
    expect(friendsSheetGate(AsyncResult.success({ friendsEnabled: false }))).toBe("dismiss");
    expect(friendsSheetGate(AsyncResult.failure(Cause.fail(new Error("unreadable"))))).toBe(
      "dismiss",
    );
    expect(friendsSheetGate(AsyncResult.success({ friendsEnabled: true }))).toBe("allow");
  });
});
