import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { ActiveTurnComposerAction } from "@noli/client-runtime/state/composer-dispatch";

import { useStableCallback } from "../../lib/useStableCallback";
import type { NativeImagePaste } from "../../state/use-composer-attachment-actions";

export function useSubmitAfterNativeImages(props: {
  readonly draftKey: string;
  readonly requestKey: string;
  readonly readResetGeneration: () => number;
  readonly blocked: boolean;
  readonly onPendingDelta?: (delta: number) => void;
  readonly readContent: () => string;
  readonly onPasteImages: NativeImagePaste;
  readonly onSubmit: (
    followUp: ActiveTurnComposerAction | undefined,
    stillCurrent: () => boolean,
  ) => void;
}) {
  type HeldSend = {
    readonly draftKey: string;
    readonly requestKey: string;
    readonly generation: number;
    readonly content: string;
    readonly followUp?: ActiveTurnComposerAction;
  };
  const pendingCount = useRef(0);
  // A native provider begins before a URI exists. One batch can contain several providers,
  // and iOS can deliver fewer URLs than requested when a provider fails.
  const undelivered = useRef(0);
  const failed = useRef(false);
  const heldSend = useRef<HeldSend | null>(null);
  const [releasedSend, setReleasedSend] = useState<HeldSend | null>(null);
  const consumedSend = useRef<HeldSend | null>(null);
  // The validation callback also runs after awaiting the native input flush.
  const requestsMatch = useStableCallback((key: string) => key === props.requestKey);
  const sendReleased = useEffectEvent((held: HeldSend) => {
    const stillCurrent = () =>
      pendingCount.current === 0 &&
      held.draftKey === props.draftKey &&
      requestsMatch(held.requestKey) &&
      held.generation === props.readResetGeneration() &&
      held.content === props.readContent();
    if (stillCurrent()) props.onSubmit(held.followUp, stillCurrent);
  });
  // oxlint-disable-next-line noli/no-unreasoned-state-sync -- submits from the render where the native images joined the draft
  useEffect(() => {
    if (!releasedSend || props.blocked || consumedSend.current === releasedSend) return;
    consumedSend.current = releasedSend;
    sendReleased(releasedSend);
  }, [releasedSend, props.blocked]);
  const settle = (count: number, success: boolean) => {
    if (!success) failed.current = true;
    pendingCount.current -= count;
    if (pendingCount.current === 0) {
      const held = heldSend.current;
      heldSend.current = null;
      if (held && !failed.current && undelivered.current === 0) setReleasedSend(held);
      undelivered.current = 0;
    }
  };
  // The native editor cancels outstanding providers on reset or unmount. Keep the
  // callback stable so an ordinary render cannot look like a cancellation.
  const providersChanged = useStableCallback((delta: number) => {
    if (delta > 0) {
      // Another paste after Send belongs to the user's next edit.
      heldSend.current = null;
      if (pendingCount.current === 0) failed.current = false;
      pendingCount.current += delta;
      undelivered.current += delta;
    } else if (delta < 0) {
      settle(-delta, true);
    }
    props.onPendingDelta?.(delta);
  });
  return {
    providersChanged,
    requestsMatch,
    isPending: () => pendingCount.current > 0,
    deferSend: (followUp?: ActiveTurnComposerAction) => {
      if (pendingCount.current === 0) return false;
      heldSend.current = {
        draftKey: props.draftKey,
        requestKey: props.requestKey,
        generation: props.readResetGeneration(),
        content: props.readContent(),
        followUp,
      };
      return true;
    },
    pasteImages: (uris: ReadonlyArray<string>) => {
      if (pendingCount.current === 0) failed.current = false;
      if (undelivered.current === 0) heldSend.current = null;
      pendingCount.current += 1;
      undelivered.current = Math.max(0, undelivered.current - uris.length);
      props.onPendingDelta?.(uris.length);
      const finish = (success: boolean) => {
        props.onPendingDelta?.(-uris.length);
        settle(1, success);
      };
      return props
        .onPasteImages(uris, (insert) => {
          // Only this synchronous attachment insertion may advance the snapshot captured
          // at Send. A native keystroke or a changed attachment list cancels the request.
          const held = heldSend.current;
          const unchanged = held && held.content === props.readContent();
          const rejected = insert();
          if (held && heldSend.current === held) {
            heldSend.current = unchanged ? { ...held, content: props.readContent() } : null;
          }
          return rejected;
        })
        .then(finish, (error: unknown) => {
          finish(false);
          throw error;
        });
    },
  };
}
