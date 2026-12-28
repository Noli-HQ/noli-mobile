import { mSource, type M } from "gt-react-native";

export type MessageResolver = M;

// Synchronous alerts and stores outside React follow the catalog actually on screen.
let current: M | undefined;
let locale: string | undefined;
export const displayedLanguage = () => locale;
let ready: (() => void) | undefined;

export function setDisplayedMessages(messages: M, language: string) {
  locale = language;
  current = messages;
  ready?.();
  ready = undefined;
}

export function whenMessagesReady(show: () => void) {
  if (current) show();
  else ready = show;
}

export const m = ((message, values) => (current ?? mSource)(message, values)) as M;
