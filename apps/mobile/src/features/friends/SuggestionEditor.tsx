import type { FriendTarget } from "@noli/client-runtime/state/friends";
import type { FriendSuggestion } from "@noli/contracts/friends";
import {
  GUEST_MESSAGE_MAX_ATTACHMENTS,
  GUEST_MESSAGE_MAX_ATTACHMENT_BYTES,
  GUEST_MESSAGE_MAX_LENGTH,
} from "@noli/contracts/guestShare";
import { useGT } from "gt-react-native";
import { useRef, useState } from "react";
import { View } from "react-native";

import { AppText as Text, AppTextInput } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { removeDocumentPickerCacheFiles } from "../../lib/composerImages";
import { beginForegroundHandoff } from "../../lib/foreground-handoff";
import { uuidv4 } from "../../lib/uuid";
import { useFriendAction } from "../../state/friends";
import { visibleText } from "./friends";

export type SuggestionDraft = FriendSuggestion & { readonly bytes: number };

export function emptySuggestion(): SuggestionDraft {
  return { id: uuidv4(), text: "", files: [], bytes: 0 };
}

async function pickSuggestionFiles(draft: SuggestionDraft): Promise<SuggestionDraft | null> {
  const end = beginForegroundHandoff();
  const staged: string[] = [];
  try {
    const { getDocumentAsync } = await import("expo-document-picker");
    const { File } = await import("expo-file-system");
    const result = await getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
    if (result.canceled) return draft;
    staged.push(...result.assets.map((asset) => asset.uri));
    let bytes = draft.bytes;
    const files = [...draft.files];
    for (const asset of result.assets) {
      const file = new File(asset.uri);
      bytes += file.size;
      if (
        !file.exists ||
        !file.size ||
        files.length >= GUEST_MESSAGE_MAX_ATTACHMENTS ||
        bytes > GUEST_MESSAGE_MAX_ATTACHMENT_BYTES ||
        asset.name.length > 255
      ) {
        return null;
      }
      files.push({
        name: asset.name,
        mimeType: asset.mimeType ?? "application/octet-stream",
        data: await file.base64(),
      });
    }
    return { ...draft, id: uuidv4(), files, bytes };
  } catch {
    return null;
  } finally {
    end();
    await removeDocumentPickerCacheFiles(staged);
  }
}

// Keep unsent suggestions only in memory. Reuse the same id after a lost reply until the draft changes.
export function SuggestionEditor(props: {
  readonly target: FriendTarget;
  readonly draft: SuggestionDraft;
  readonly updateDraft: (draft: SuggestionDraft, previousId?: string) => void;
  readonly full: boolean;
  readonly disconnected: boolean;
}) {
  const { target, draft, updateDraft, full } = props;
  const { act, busy, error } = useFriendAction(target.environmentId);
  const gt = useGT();
  const [failed, setFailed] = useState(false);
  const [picking, setPicking] = useState(false);
  const picker = useRef(false);
  const disabled = full || busy || picking;
  const attach = async () => {
    if (picker.current || disabled) return;
    picker.current = true;
    setFailed(false);
    setPicking(true);
    const next = await pickSuggestionFiles(draft);
    picker.current = false;
    setPicking(false);
    if (!next) setFailed(true);
    else if (next !== draft) updateDraft(next, draft.id);
  };
  const submit = async () => {
    if (disabled || props.disconnected || (!draft.text.trim() && !draft.files.length)) return;
    const { id, text, files } = draft;
    if (
      await act({
        type: "suggest",
        address: target.address,
        shareId: target.shareId,
        suggestion: { id, text, files },
      })
    ) {
      updateDraft(emptySuggestion(), draft.id);
    }
  };
  return (
    <View className="gap-2 border-t border-composer-border pt-3">
      <Text textRole="headline">{gt`Suggest a message`}</Text>
      <AppTextInput
        multiline
        editable={!disabled}
        maxLength={GUEST_MESSAGE_MAX_LENGTH}
        value={draft.text}
        accessibilityLabel={gt`Suggest a message`}
        className="min-h-24"
        onChangeText={(text) => updateDraft({ ...draft, text, id: uuidv4() })}
      />
      {draft.files.length ? (
        <Text textRole="footnote">
          {draft.files.map((file) => visibleText(file.name)).join("\n")}
        </Text>
      ) : null}
      {full ? <Text>{gt`The owner needs to send or dismiss a suggestion first.`}</Text> : null}
      {failed || error ? (
        <Text accessibilityRole="alert" className="text-danger-foreground">
          {failed ? gt`Choose up to four readable files, 10 MB total.` : error}
        </Text>
      ) : null}
      <View className="flex-row flex-wrap items-center justify-end gap-2">
        {draft.files.length ? (
          <Button
            tone="text"
            label={gt`Clear files`}
            disabled={busy || picking}
            onPress={() => updateDraft({ ...draft, id: uuidv4(), files: [], bytes: 0 })}
          />
        ) : null}
        {draft.files.length < GUEST_MESSAGE_MAX_ATTACHMENTS ? (
          <Button
            tone="secondary"
            label={gt`Attach`}
            loading={picking}
            disabled={disabled}
            onPress={() => void attach()}
          />
        ) : null}
        <Button
          label={gt`Send to owner`}
          disabled={disabled || props.disconnected || (!draft.text.trim() && !draft.files.length)}
          loading={busy}
          onPress={() => void submit()}
        />
      </View>
    </View>
  );
}
