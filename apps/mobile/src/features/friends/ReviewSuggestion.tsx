import type { EnvironmentId, GuestShareId, ThreadId } from "@noli/contracts/baseSchemas";
import type { ThreadGuestMessage } from "@noli/contracts/guestShare";
import { useGT } from "gt-react-native";
import { useState, type ReactNode } from "react";
import { View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import * as Dialog from "../../components/ui/Dialog";
import { useFriendAction, useFriendHost } from "../../state/friends";
import { reviewText, visibleText } from "./friends";

export function ReviewSuggestion(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly shareId: GuestShareId;
  readonly name: string;
  readonly message: ThreadGuestMessage;
  readonly children?: ReactNode;
}) {
  const { environmentId, threadId, shareId, message } = props;
  const gt = useGT();
  const { operate } = useFriendHost(environmentId);
  const { act, error, busy } = useFriendAction(environmentId);
  const [expanded, setExpanded] = useState(false);
  const { body, collapsed } = reviewText(message.text, expanded);
  const resolve = (type: "send" | "dismiss") =>
    void act({ type, threadId, shareId, guestMessageId: message.id });
  const attached = message.attachments?.length;
  return (
    <View className="my-2 gap-2 border-y border-border px-2 py-3">
      <Text textRole="footnote" className="text-foreground-muted">
        {gt`Suggestion from ${{ name: visibleText(props.name) }}`}
      </Text>
      {body ? (
        <Text selectable className="text-base">
          {body}
        </Text>
      ) : null}
      {collapsed ? (
        <Button tone="secondary" label={gt`Show full message`} onPress={() => setExpanded(true)} />
      ) : null}
      {message.attachments?.map((file) => (
        <Text key={file.id} className="text-sm text-foreground-muted">
          {gt`${{ file: visibleText(file.name) }} (${{ bytes: file.sizeBytes }} bytes)`}
        </Text>
      ))}
      {props.children}
      {error ? (
        <Text accessibilityRole="alert" className="text-sm text-danger-foreground">
          {error}
        </Text>
      ) : null}
      {operate ? (
        <View className="flex-row flex-wrap justify-end gap-2">
          <Button
            tone="text"
            label={gt`Dismiss`}
            disabled={busy}
            onPress={() => resolve("dismiss")}
          />
          <Button
            label={gt`Send to agent`}
            disabled={busy || collapsed}
            onPress={() => {
              if (!attached) return resolve("send");
              void Dialog.confirm({
                title: gt`Send this suggestion and its files to the agent?`,
                confirmText: gt`Send to agent`,
                onConfirm: () => resolve("send"),
              });
            }}
          />
        </View>
      ) : null}
    </View>
  );
}
