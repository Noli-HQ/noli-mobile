import type { EnvironmentId, GuestShareId, ThreadId } from "@noli/contracts/baseSchemas";
import { friendInviteUrl, type FriendsState } from "@noli/contracts/friends";
import { useGT, useLocale } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import * as Dialog from "../../components/ui/Dialog";
import { ListActionRow } from "../../components/ui/ListActionRow";
import { ListSection } from "../../components/ui/ListSection";
import { cn } from "../../lib/cn";
import { tryCopyTextWithHaptic } from "../../lib/copyTextWithHaptic";
import { randomHex, uuidv4 } from "../../lib/uuid";
import { useFriendAction } from "../../state/friends";
import {
  canInvite,
  canRenew,
  canShare,
  canShareWith,
  friendLabel,
  friendShare,
  type Friend,
  type SharedThread,
} from "./friends";

export function Sharing(props: {
  readonly environmentId: EnvironmentId;
  readonly state: FriendsState;
  readonly manage: boolean;
  readonly thread: SharedThread | null;
}) {
  const { state, manage, thread, environmentId } = props;
  const gt = useGT();
  const locale = useLocale();
  const { act, busy, error } = useFriendAction(environmentId);
  const [notice, setNotice] = useState<string | null>(null);
  const share = friendShare(thread?.guestShare);
  const remote = state.mesh?.remote ?? state.offlineAccess?.remote ?? [];
  const hosted = state.mesh?.hosted ?? state.hosted ?? state.shares.length;
  const disclosure = gt`Your friend can read the full history, live output and files, including sensitive content. You choose which suggestions to send to the agent.`;
  const sameGateway = (latest: FriendsState) =>
    latest.entrance.address === state.entrance.address &&
    latest.name === state.name &&
    latest.mesh?.key === state.mesh?.key;
  const copy = async (secret: string, title: string) => {
    const address = state.entrance.address;
    if (!address) return;
    const url = friendInviteUrl({ address, secret, title: title.slice(0, 256), name: state.name });
    const copied = await tryCopyTextWithHaptic(url, { target: "invite" });
    setNotice(
      copied
        ? gt`Invite copied. Send it privately to one person.`
        : gt`The invite is active, but copying failed. Copy a new invite or revoke it below.`,
    );
  };
  const identity = (friend: Friend) =>
    friendLabel(friend.id, friend.name ?? gt`Invitation pending`, state.friends);
  const joinedAt = (friend: Friend) =>
    friend.joinedAt === null
      ? undefined
      : gt`Joined ${{ date: new Date(friend.joinedAt).toLocaleString(locale) }}`;
  const invite = (thread: SharedThread, friend?: Friend) => {
    void Dialog.confirm({
      title: friend
        ? gt`Share with ${{ name: identity(friend) }}?`
        : gt`Share this thread and copy an invite?`,
      message: friend ? [joinedAt(friend), disclosure].join("\n") : disclosure,
      confirmText: friend ? gt`Share thread` : gt`Copy invite`,
      onConfirm: async () => {
        setNotice(null);
        const secret = friend ? undefined : randomHex(16);
        const ok = await act(
          {
            type: "share",
            threadId: thread.id,
            friendId: friend?.id ?? uuidv4(),
            id: uuidv4(),
            ...(secret ? { secret } : {}),
          },
          sameGateway,
        );
        if (secret && ok) await copy(secret, thread.title);
      },
    });
  };
  const renew = (friend: Friend, title: string) => {
    void Dialog.confirm({
      title: gt`Replace this invite?`,
      message: gt`The old link will stop working.`,
      confirmText: gt`Copy new invite`,
      onConfirm: async () => {
        setNotice(null);
        const secret = randomHex(16);
        if (await act({ type: "renew", friendId: friend.id, secret }, sameGateway))
          await copy(secret, title);
      },
    });
  };
  const remove = (friend: Friend) => {
    const joined = friend.joinedAt !== null;
    void Dialog.confirm({
      title: joined ? gt`Remove ${{ name: identity(friend) }}?` : gt`Revoke this invite?`,
      message: [
        joinedAt(friend) ?? identity(friend),
        gt`This ends access to all threads shared with them through this machine and discards waiting suggestions.`,
      ].join("\n"),
      confirmText: joined ? gt`Remove friend` : gt`Revoke invite`,
      destructive: true,
      onConfirm: () => {
        setNotice(null);
        void act({ type: "remove", friendId: friend.id }, (latest) =>
          latest.friends.some((f) => f.id === friend.id && f.joinedAt === friend.joinedAt),
        );
      },
    });
  };
  const stop = (target?: { threadId: ThreadId; shareId: GuestShareId }) => {
    void Dialog.confirm({
      title: target
        ? gt`Stop sharing this thread?`
        : gt`Stop all sharing from and through this machine?`,
      message: gt`Waiting suggestions will be discarded. Unused invites stay valid until revoked or expired.`,
      confirmText: gt`Stop sharing`,
      destructive: true,
      onConfirm: () => {
        setNotice(null);
        void act(target ? { type: "stop", ...target } : { type: "stopAll" });
      },
    });
  };
  const current = state.shares.find((item) => item.threadId === thread?.id);
  const activeId = share?.id ?? current?.shareId;
  const recipientId = share?.friendId ?? current?.friendId;
  const recipient =
    recipientId && !current?.gateway && (!share || share.host === "self")
      ? state.friends.find((f) => f.id === recipientId)
      : undefined;
  const recipientLabel = recipient
    ? identity(recipient)
    : recipientId && share?.guestName
      ? friendLabel(recipientId, share.guestName, state.friends)
      : null;
  return (
    <>
      {thread ? (
        <View className="gap-3">
          <Text textRole="headline" numberOfLines={3}>
            {thread.title}
          </Text>
          {activeId ? (
            <>
              <Text className="text-sm">
                {recipientLabel
                  ? gt`Shared with ${{ name: recipientLabel }}`
                  : gt`This thread is shared.`}
              </Text>
              {recipient && recipient.joinedAt !== null ? (
                <Text textRole="footnote">{joinedAt(recipient)}</Text>
              ) : null}
              <Button
                tone="secondary"
                label={gt`Stop sharing`}
                disabled={busy}
                onPress={() => stop({ threadId: thread.id, shareId: activeId })}
              />
            </>
          ) : manage && canShare(state, thread) ? (
            <ListSection title={gt`Share with a friend`} footer={disclosure}>
              {state.friends
                .filter((f) => canShareWith(state, f))
                .map((f) => (
                  <ListActionRow
                    key={f.id}
                    label={identity(f)}
                    description={joinedAt(f)}
                    disabled={busy}
                    onPress={() => invite(thread, f)}
                  />
                ))}
              <ListActionRow
                icon="link"
                label={gt`Copy invite link`}
                disabled={busy}
                onPress={() => invite(thread)}
              />
            </ListSection>
          ) : manage && canInvite(state) ? (
            <Text textRole="footnote">{gt`This thread can’t be shared.`}</Text>
          ) : null}
        </View>
      ) : null}
      {error || notice ? (
        <Text
          accessibilityLiveRegion="polite"
          className={error ? "text-danger-foreground" : "text-foreground"}
        >
          {error ?? notice}
        </Text>
      ) : null}
      {manage && !canInvite(state) ? (
        <Text textRole="footnote" className="text-foreground-muted">
          {gt`Set up sharing in Friends on your computer to invite someone.`}
        </Text>
      ) : null}
      {manage && state.friends.length ? (
        <ListSection title={gt`Friends and invites`}>
          {state.friends.map((f, index) => {
            const local = state.shares.filter((s) => s.friendId === f.id && !s.gateway);
            const hostedElsewhere = remote.filter((r) => r.friendId === f.id);
            const joined = f.joinedAt !== null;
            const date = new Date(f.joinedAt ?? f.expiresAt).toLocaleDateString(locale);
            return (
              <View
                className={cn(
                  "gap-2 px-4 py-3",
                  index < state.friends.length - 1 && "border-b border-separator",
                )}
                key={f.id}
              >
                <Text textRole="headline">{identity(f)}</Text>
                <Text textRole="footnote" className="text-foreground-muted">
                  {f.unpaired
                    ? gt`No longer paired`
                    : joined
                      ? joinedAt(f)
                      : gt`Invite expiry ${{ date }}`}
                </Text>
                {f.invitedBy ? (
                  <Text textRole="footnote">{gt`Invited by ${{ name: f.invitedBy }}`}</Text>
                ) : null}
                {local.map((s) => (
                  <View key={s.shareId} className="gap-1">
                    <Text>{s.title}</Text>
                    {s.waiting ? (
                      <Text textRole="footnote">{gt`Waiting suggestions ${{ count: s.waiting }}`}</Text>
                    ) : null}
                    {s.threadId !== thread?.id ? (
                      <View className="self-start">
                        <Button
                          size="compact"
                          tone="secondary"
                          disabled={busy}
                          label={gt`Stop sharing`}
                          onPress={() => stop({ threadId: s.threadId, shareId: s.shareId })}
                        />
                      </View>
                    ) : null}
                  </View>
                ))}
                {hostedElsewhere.map((s) => (
                  <Text key={s.shareId}>
                    {gt`${{ title: s.title }} on ${{ machine: s.label }}`}
                  </Text>
                ))}
                {joined && !f.seen ? <Text>{gt`Is this who you invited?`}</Text> : null}
                <View className="flex-row flex-wrap gap-2">
                  {joined && !f.seen ? (
                    <Button
                      size="compact"
                      disabled={busy}
                      label={gt`Yes`}
                      onPress={() => void act({ type: "seen", friendId: f.id })}
                    />
                  ) : null}
                  {canRenew(state, f) ? (
                    <Button
                      size="compact"
                      tone="secondary"
                      disabled={busy}
                      label={gt`Copy new invite`}
                      onPress={() => renew(f, local[0]?.title ?? hostedElsewhere[0]?.title ?? "")}
                    />
                  ) : null}
                  <Button
                    size="compact"
                    tone="text"
                    disabled={busy}
                    label={joined ? gt`Remove friend` : gt`Revoke invite`}
                    accessibilityLabel={[
                      joined ? gt`Remove friend` : gt`Revoke invite`,
                      identity(f),
                    ].join(" ")}
                    onPress={() => remove(f)}
                  />
                </View>
              </View>
            );
          })}
        </ListSection>
      ) : null}
      {manage
        ? state.shares
            .filter((s) => s.gateway && s.threadId !== thread?.id)
            .map((s) => (
              <ListSection key={s.shareId} title={s.title}>
                <ListActionRow
                  disabled={busy}
                  label={gt`Stop sharing`}
                  tone="danger"
                  onPress={() => stop({ threadId: s.threadId, shareId: s.shareId })}
                />
              </ListSection>
            ))
        : null}
      {hosted > 0 ? (
        <View className="gap-2">
          {state.waiting?.count ? (
            <Text>{gt`Waiting suggestions ${{ count: state.waiting.count }}`}</Text>
          ) : null}
          <Button
            tone="secondary"
            disabled={busy}
            label={gt`Stop all sharing`}
            onPress={() => stop()}
          />
        </View>
      ) : null}
    </>
  );
}
