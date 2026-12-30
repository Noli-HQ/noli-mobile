import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, GuestShareId, ThreadId } from "@noli/contracts/baseSchemas";
import { useNavigation, usePreventRemove, type StaticScreenProps } from "@react-navigation/native";
import * as Option from "effect/Option";
import { useGT } from "gt-react-native";
import { useEffect, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import * as Dialog from "../../components/ui/Dialog";
import { ListRow } from "../../components/ui/ListRow";
import { ListSection } from "../../components/ui/ListSection";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { SheetPane } from "../../components/ui/SheetPane";
import { useFriendHost } from "../../state/friends";
import { mobilePreferencesAtom } from "../../state/preferences";
import { useEnvironmentThread } from "../../state/threads";
import { friendsSheetGate, sharedListing } from "./friends";
import { Sharing } from "./Sharing";
import { Delivery, SharedReader } from "./SharedReader";
import { emptySuggestion, type SuggestionDraft } from "./SuggestionEditor";

type Target = { readonly environmentId: EnvironmentId; readonly threadId?: ThreadId };
type Reader = {
  readonly address: string;
  readonly shareId: GuestShareId;
  readonly draft: SuggestionDraft;
};

export function FriendsSheet({ route }: StaticScreenProps<Target>) {
  const navigation = useNavigation();
  const preferences = useAtomValue(mobilePreferencesAtom);
  const gate = friendsSheetGate(preferences);
  const dismissed = useRef(false);

  // oxlint-disable-next-line noli/no-unreasoned-state-sync -- dismisses restored or active Friends routes when Friends is disabled in Labs
  useEffect(() => {
    if (gate !== "dismiss" || dismissed.current) return;
    dismissed.current = true;
    if (navigation.canGoBack()) navigation.goBack();
  }, [gate, navigation]);

  if (gate !== "allow") return null;
  return <Friends key={route.params.environmentId} {...route.params} />;
}

function Friends({ environmentId, threadId }: Target) {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { state, manage, operate, watch, failed, retry, label } = useFriendHost(environmentId);
  const detail = useEnvironmentThread(environmentId, operate ? (threadId ?? null) : null);
  const thread = detail.status === "live" ? (Option.getOrNull(detail.data)?.thread ?? null) : null;
  // Never put invite URLs, another machine's address, or a suggestion draft into navigation state.
  const [reader, setReader] = useState<Reader | null>(null);
  const owner = state?.connections.find((c) => c.address === reader?.address);
  const dirty = !!reader && (reader.draft.text.length > 0 || reader.draft.files.length > 0);
  const discard = (onConfirm: () => void) => {
    if (!dirty) return onConfirm();
    void Dialog.confirm({
      title: gt`Discard changes?`,
      message: gt`Your unsaved changes will be lost.`,
      confirmText: gt`Discard changes`,
      destructive: true,
      onConfirm,
    });
  };
  usePreventRemove(dirty, ({ data }) => discard(() => navigation.dispatch(data.action)));
  const back = () => discard(() => setReader(null));
  const content = () => {
    if (!watch) return <Text>{gt`Reconnect to this machine to use Friends.`}</Text>;
    if (failed)
      return (
        <>
          <Text accessibilityRole="alert">{gt`Couldn’t load Friends on this machine.`}</Text>
          <Button tone="secondary" label={gt`Try again`} onPress={retry} />
        </>
      );
    if (!state) return <AppActivityIndicator />;
    if (!operate) return <Text>{gt`You don’t have access to Friends on this machine.`}</Text>;
    if (reader) {
      return (
        <SharedReader
          key={reader.shareId}
          owner={owner}
          shareId={reader.shareId}
          environmentId={environmentId}
          back={back}
          onLeft={() => setReader(null)}
          draft={reader.draft}
          updateDraft={(draft, previousId) =>
            setReader((current) =>
              current?.address === reader.address &&
              current.shareId === reader.shareId &&
              (previousId === undefined || current.draft.id === previousId)
                ? { ...current, draft }
                : current,
            )
          }
        />
      );
    }
    return (
      <>
        {threadId && !thread ? <Text>{gt`Waiting for the current thread to sync.`}</Text> : null}
        <Sharing environmentId={environmentId} state={state} manage={manage} thread={thread} />
        {state.connections.map((connection) => {
          const { address, name } = connection;
          const available = connection.threads.filter((t) => sharedListing(connection, t.shareId));
          return (
            <View className="gap-3" key={address}>
              {available.length ? (
                <ListSection title={gt`Shared by ${{ name }}`}>
                  {available.map((t) => (
                    <ListRow
                      key={t.shareId}
                      label={t.title}
                      description={
                        t.unavailable || connection.status !== "online"
                          ? gt`Offline`
                          : connection.opened.includes(t.shareId)
                            ? undefined
                            : gt`New`
                      }
                      onPress={() =>
                        setReader({ address, shareId: t.shareId, draft: emptySuggestion() })
                      }
                    />
                  ))}
                </ListSection>
              ) : (
                <Text textRole="footnote" className="text-foreground-muted">
                  {connection.status === "removed" || connection.status === "used"
                    ? gt`Ask ${{ name }} for a new invite.`
                    : gt`No threads available from ${{ name }}.`}
                </Text>
              )}
              {connection.deliveries
                ?.filter(
                  (d) =>
                    d.id === "leave" ||
                    ((d.status === "unsent" || d.status === "failed") &&
                      !sharedListing(connection, d.shareId)),
                )
                .map((item) => (
                  <Delivery
                    key={item.shareId + ":" + item.id}
                    environmentId={environmentId}
                    address={address}
                    item={item}
                  />
                ))}
            </View>
          );
        })}
        <Text textRole="footnote" className="text-foreground-muted">
          {gt`Use Friends on your computer to join an invitation, forget a connection or manage sharing across machines.`}
        </Text>
      </>
    );
  };
  return (
    <SheetPane>
      <SheetHeader title={gt`Friends`} subtitle={label} onClose={() => navigation.goBack()} />
      <ScreenContent>
        <ScrollView
          key={reader?.shareId ?? "friends"}
          nestedScrollEnabled
          className="flex-1"
          contentInsetAdjustmentBehavior="automatic"
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="gap-5 px-5 pt-4"
          contentContainerStyle={{ paddingBottom: Math.max(18, insets.bottom) + 16 }}
        >
          {content()}
        </ScrollView>
      </ScreenContent>
    </SheetPane>
  );
}
