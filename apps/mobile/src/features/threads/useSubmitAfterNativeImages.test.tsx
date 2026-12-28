import { act, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";
import { useSubmitAfterNativeImages } from "./useSubmitAfterNativeImages";

function setup() {
  const root = createRoot(document.createElement("div"));
  let queue: ReturnType<typeof useSubmitAfterNativeImages>;
  let generation = 0;
  let blocked = false;
  let draft = "draft";
  const onSubmit = vi.fn();
  let stillCurrent = () => false;
  const preparations: Array<(success: boolean) => void> = [];
  const onPasteImages = (_uris: readonly string[], commit: (insert: () => number) => number) =>
    new Promise<boolean>((resolve) =>
      preparations.push((success) => {
        if (success)
          commit(() => {
            draft += " [image]";
            return 0;
          });
        resolve(success);
      }),
    );
  function Probe() {
    const current = useSubmitAfterNativeImages({
      draftKey: "draft",
      readResetGeneration: () => generation,
      blocked,
      readContent: () => draft,
      onPasteImages,
      onSubmit: (action, validate) => {
        stillCurrent = validate;
        if (!blocked) onSubmit(action);
      },
    });
    useLayoutEffect(() => {
      queue = current;
    });
    return null;
  }
  const render = () => act(() => root.render(<Probe />));
  render();
  return {
    get queue() {
      return queue!;
    },
    onSubmit,
    afterFlush: () => stillCurrent(),
    edit(value: string) {
      draft = value;
      render();
    },
    setBlocked(value: boolean) {
      blocked = value;
      render();
    },
    reset() {
      generation += 1;
      render();
    },
    async finish(success: boolean) {
      await act(async () => {
        preparations.shift()!(success);
      });
    },
    [Symbol.dispose]() {
      act(() => root.unmount());
    },
  };
}

it("does not send when conversion finishes without adding an image", async () => {
  using state = setup();
  const paste = state.queue.pasteImages(["image"]);
  expect(state.queue.deferSend()).toBe(true);
  await state.finish(false);
  await paste;
  expect(state.onSubmit).not.toHaveBeenCalled();

  const first = state.queue.pasteImages(["failed"]);
  const second = state.queue.pasteImages(["successful"]);
  state.queue.deferSend();
  await state.finish(false);
  await state.finish(true);
  await Promise.all([first, second]);
  expect(state.onSubmit).not.toHaveBeenCalled();

  const retry = state.queue.pasteImages(["retry"]);
  state.queue.deferSend();
  await state.finish(true);
  await retry;
  expect(state.onSubmit).toHaveBeenCalledOnce();
});

it("waits for other attachment preparation and sends once after all images join the draft", async () => {
  using state = setup();
  const first = state.queue.pasteImages(["first"]);
  const second = state.queue.pasteImages(["second"]);
  state.queue.deferSend("queue");
  state.queue.deferSend("steer");
  await state.finish(true);
  expect(state.onSubmit).not.toHaveBeenCalled();
  state.setBlocked(true);
  await state.finish(true);
  await Promise.all([first, second]);
  expect(state.onSubmit).not.toHaveBeenCalled();
  state.setBlocked(false);
  expect(state.onSubmit).toHaveBeenCalledExactlyOnceWith("steer");
  state.setBlocked(true);
  state.setBlocked(false);
  expect(state.onSubmit).toHaveBeenCalledOnce();
});

it("holds Send from the first provider event through delivery and conversion", async () => {
  using state = setup();
  const changed = state.queue.providersChanged;
  changed(1);
  expect(state.queue.deferSend("steer")).toBe(true);
  state.setBlocked(false);
  expect(state.queue.providersChanged).toBe(changed);
  expect(state.queue.isPending()).toBe(true);
  const paste = state.queue.pasteImages(["image"]);
  changed(-1);
  expect(state.queue.isPending()).toBe(true);
  expect(state.onSubmit).not.toHaveBeenCalled();
  await state.finish(true);
  await paste;
  expect(state.queue.isPending()).toBe(false);
  expect(state.onSubmit).toHaveBeenCalledExactlyOnceWith("steer");
});

it("discards a held send on missing or partial delivery, reset, or cancellation", async () => {
  using state = setup();
  const changed = state.queue.providersChanged;
  changed(1);
  state.queue.deferSend();
  changed(-1);
  expect(state.queue.isPending()).toBe(false);
  changed(2);
  state.queue.deferSend();
  const partial = state.queue.pasteImages(["only-one"]);
  changed(-2);
  await state.finish(true);
  await partial;
  expect(state.onSubmit).not.toHaveBeenCalled();
  changed(1);
  state.queue.deferSend();
  state.reset();
  changed(-1);
  expect(state.queue.deferSend()).toBe(false);
  changed(1);
  state.queue.deferSend();
  const paste = state.queue.pasteImages(["old"]);
  state.reset();
  changed(-1);
  await state.finish(true);
  await paste;
  expect(state.queue.isPending()).toBe(false);
  expect(state.onSubmit).not.toHaveBeenCalled();
});

it("does not send edits made after tapping Send during provider loading or conversion", async () => {
  using state = setup();
  for (const phase of ["loading", "converting", "blocked"]) {
    state.queue.providersChanged(1);
    state.queue.deferSend();
    if (phase === "loading") state.edit("replacement");
    const paste = state.queue.pasteImages(["image"]);
    state.queue.providersChanged(-1);
    if (phase === "converting") state.edit("new typing");
    if (phase === "blocked") state.setBlocked(true);
    await state.finish(true);
    await paste;
    if (phase === "blocked") {
      state.edit("new message");
      state.setBlocked(false);
    }
    expect(state.onSubmit).not.toHaveBeenCalled();
  }
});

it("cancels the released send if a second paste starts during native flush", async () => {
  using state = setup();
  const first = state.queue.pasteImages(["first"]);
  state.queue.deferSend("queue");
  await state.finish(true);
  await first;
  expect(state.afterFlush()).toBe(true);
  state.queue.providersChanged(1);
  expect(state.afterFlush()).toBe(false);
  const second = state.queue.pasteImages(["second"]);
  state.queue.providersChanged(-1);
  await state.finish(true);
  await second;
  expect(state.afterFlush()).toBe(false);
  expect(state.onSubmit).toHaveBeenCalledOnce();
});
