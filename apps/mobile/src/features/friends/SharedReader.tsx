import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { FriendTarget } from "@noli/client-runtime/state/friends";
import { buildThreadFeed, createThreadFeedCache } from "@noli/client-runtime/work-log/thread-feed";
import type { EnvironmentId, GuestShareId } from "@noli/contracts/baseSchemas";
import type { FriendDelivery } from "@noli/contracts/friends";
import { GUEST_PENDING_MESSAGE_LIMIT } from "@noli/contracts/guestShare";
import { useGT, useLocale, useMessages } from "gt-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import * as Dialog from "../../components/ui/Dialog";
import { friends, useFriendAction } from "../../state/friends";
import { ReadOnlyActivityRow } from "../threads/LinkedThreadSheet";
import { isFallbackMessage } from "../threads/turn-rows";
import {
  createReaderAtom,
  outstandingDeliveries,
  readerAccess,
  visibleText,
  type Connection,
} from "./friends";
import { SuggestionEditor, type SuggestionDraft } from "./SuggestionEditor";

export function Delivery(props: {
  readonly address: string;
  readonly environmentId: EnvironmentId;
  readonly item: FriendDelivery;
}) {
  const { item, environmentId, address } = props;
  const gt = useGT();
  const { act, error, busy } = useFriendAction(environmentId);
  const key = { address, shareId: item.shareId, id: item.id };
  const failed = item.status === "failed" || item.status === "unsent";
  return (
    <View className="gap-2">
      <Text textRole="headline">{item.id === "leave" ? gt`Leave shared thread` : item.title}</Text>
      <Text textRole="footnote">{failed ? gt`Not sent` : gt`Waiting for delivery`}</Text>
      {item.text ? <Text selectable>{item.text}</Text> : null}
      {item.files.length ? <Text>{item.files.map(visibleText).join(", ")}</Text> : null}
      {error ? (
        <Text accessibilityRole="alert" className="text-danger-foreground">
          {error}
        </Text>
      ) : null}
      {failed ? (
        <View className="flex-row flex-wrap gap-2">
          {item.status === "failed" ? (
            <Button
              size="compact"
              disabled={busy}
              label={gt`Retry`}
              onPress={() => void act({ type: "retry", ...key })}
            />
          ) : null}
          <Button
            tone="secondary"
            size="compact"
            disabled={busy}
            label={gt`Dismiss`}
            onPress={() => void act({ type: "discard", ...key })}
          />
        </View>
      ) : null}
    </View>
  );
}

type ReaderProps = {
  readonly owner: Connection | undefined;
  readonly shareId: GuestShareId;
  readonly environmentId: EnvironmentId;
  readonly back: () => void;
  readonly onLeft: () => void;
  readonly draft: SuggestionDraft;
  readonly updateDraft: (draft: SuggestionDraft, previousId?: string) => void;
};

// The host can remove the listing before replying to Leave. Keep the action
// mounted for this reader, but drop its transcript immediately on lost access.
export function SharedReader(props: ReaderProps) {
  const gt = useGT();
  const action = useFriendAction(props.environmentId);
  const access = readerAccess(props.owner, props.shareId, action.busy);
  if (access === "leaving") return <AppActivityIndicator />;
  if (access === "revoked") {
    return (
      <>
        <Text>{gt`You no longer have access to this shared thread.`}</Text>
        <Button tone="secondary" label={gt`Back to Friends`} onPress={props.back} />
      </>
    );
  }
  return <ListedReader {...props} {...access} action={action} />;
}

function ListedReader(
  props: ReaderProps & {
    readonly owner: Connection;
    readonly listing: Connection["threads"][number];
    readonly action: ReturnType<typeof useFriendAction>;
  },
) {
  const { owner, listing, environmentId, back } = props;
  const { address } = owner;
  const { shareId } = listing;
  const target: FriendTarget = { environmentId, shareId, address };
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const { act, error, busy } = props.action;
  // An offline owner still has the same share and its last readable projection.
  const source = friends.thread(target);
  const reader = useMemo(() => createReaderAtom(source), [source]);
  const { view, disconnected: streamOffline, failed } = useAtomValue(reader);
  const disconnected =
    !failed && (streamOffline || owner.status === "offline" || !!listing.unavailable);
  const retry = useAtomRefresh(reader);
  const projection = view?.thread.projection;
  const loaded = !!projection;
  const opened = owner.opened.includes(shareId);
  const recorded = useRef(false);
  // oxlint-disable-next-line noli/no-unreasoned-state-sync -- Mark only a loaded shared thread as read on its host.
  useEffect(() => {
    if (!loaded || disconnected || opened || recorded.current) return;
    recorded.current = true;
    void act({ type: "opened", address, shareId });
  }, [loaded, disconnected, opened, address, shareId, act]);
  const [cache] = useState(() => createThreadFeedCache());
  const feed = projection
    ? buildThreadFeed(projection.visibleTurnItems, {
        attempts: projection.attempts,
        nodes: projection.nodes,
        cache,
        resolve: m,
        locale,
      })
    : [];
  const messages = view?.suggestions ?? [];
  const deliveries = outstandingDeliveries(shareId, owner.deliveries ?? [], messages);
  const pending =
    deliveries.filter((d) => d.status !== "unsent").length +
    messages.filter((message) => message.status === "pending").length;
  const leave = () =>
    void Dialog.confirm({
      title: gt`Leave this shared thread?`,
      message: gt`You’ll lose access to its history and any unsent draft.`,
      confirmText: gt`Leave`,
      destructive: true,
      onConfirm: async () => {
        if (await act({ type: "leave", shareId, address })) props.onLeft();
      },
    });
  return (
    <>
      <View className="gap-2">
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <Button
            size="compact"
            tone="text"
            icon="chevron.left"
            label={gt`Friends`}
            onPress={back}
          />
          <Button
            size="compact"
            tone="secondary"
            disabled={busy}
            label={gt`Leave`}
            onPress={leave}
          />
        </View>
        <Text textRole="headline">{listing.title}</Text>
        <Text
          textRole="footnote"
          className="text-foreground-muted"
        >{gt`Shared by ${{ name: owner.name }}`}</Text>
        {error ? (
          <Text accessibilityRole="alert" className="text-danger-foreground">
            {error}
          </Text>
        ) : null}
      </View>
      {disconnected ? (
        <View className="gap-2">
          <Text accessibilityRole="alert">{gt`The owner’s machine is offline or this thread is unavailable.`}</Text>
          <Button tone="secondary" label={gt`Try again`} onPress={retry} />
        </View>
      ) : null}
      {failed ? (
        <View className="gap-2">
          <Text accessibilityRole="alert">{gt`Couldn’t open this shared thread.`}</Text>
          <Button tone="secondary" label={gt`Try again`} onPress={retry} />
        </View>
      ) : !projection || !view ? (
        disconnected ? null : (
          <AppActivityIndicator />
        )
      ) : (
        <>
          {view.thread.historyCursor !== null ? (
            <Button
              tone="secondary"
              loading={view.history.loading}
              disabled={view.history.loading || disconnected}
              label={view.history.failed ? gt`Retry earlier messages` : gt`Load earlier messages`}
              onPress={() => view.loadEarlier()}
            />
          ) : null}
          {!feed.length ? <Text>{gt`Nothing in this thread yet.`}</Text> : null}
          {feed.map((entry) => {
            if (entry.type === "activity-group")
              return (
                <View key={entry.id} className="gap-2">
                  {entry.activities.map((activity) => (
                    <ReadOnlyActivityRow key={activity.id} activity={activity} target={target} />
                  ))}
                </View>
              );
            // A friend's transcript is untrusted. Never resolve its links, files or thread ids on this device.
            if (entry.type === "sent-message")
              return (
                <Text key={entry.id} selectable>
                  {entry.text}
                </Text>
              );
            if (entry.type !== "message" || isFallbackMessage(entry.message.projectedItem))
              return null;
            const { message } = entry;
            return (
              <View
                key={entry.id}
                className={
                  message.role === "user"
                    ? "max-w-[90%] self-end rounded-xl bg-user-bubble px-3.5 py-2.5"
                    : "gap-1"
                }
              >
                {message.text ? (
                  <Text
                    selectable
                    className={
                      message.role === "user" ? "text-user-bubble-foreground" : "text-foreground"
                    }
                  >
                    {message.text}
                  </Text>
                ) : null}
                {message.attachments.map((file) => (
                  <Text key={file.id} textRole="footnote">
                    {visibleText(file.name)}
                  </Text>
                ))}
              </View>
            );
          })}
        </>
      )}
      {messages.map((message) => (
        <View key={message.id} className="gap-1">
          <Text textRole="footnote" className="text-foreground-muted">
            {message.status === "sent"
              ? gt`Sent to agent`
              : message.status === "dismissed"
                ? gt`Dismissed`
                : gt`Waiting for the owner`}
          </Text>
          <Text selectable>{message.text}</Text>
          {message.attachments?.map((file) => (
            <Text key={file.id}>{visibleText(file.name)}</Text>
          ))}
        </View>
      ))}
      {deliveries.map((item) => (
        <Delivery key={item.id} item={item} address={address} environmentId={environmentId} />
      ))}
      {loaded && !busy ? (
        <SuggestionEditor
          target={target}
          disconnected={disconnected}
          full={pending >= GUEST_PENDING_MESSAGE_LIMIT}
          draft={props.draft}
          updateDraft={props.updateDraft}
        />
      ) : null}
    </>
  );
}
