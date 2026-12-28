import { DEFAULT_BASE_FONT_SIZE } from "../../../../lib/appearancePreferences";

/** A mode card's least width at text scale 1: its 56pt preview, padding and border, and a label. */
const MODE_CARD_MIN_WIDTH = 80;
export const MODE_CARD_GAP = 8;
export const THEME_CARD_GAP = 12;

/**
 * Four mode cards across when each gets its least width at the labels' text scale, else two by
 * two. The labels are body text: the app's text size, then the OS's font scale on top.
 */
export function modeCardColumns(rowWidth: number, baseFontSize: number, fontScale: number): 2 | 4 {
  const textScale = (baseFontSize / DEFAULT_BASE_FONT_SIZE) * fontScale;
  const across = (rowWidth - 3 * MODE_CARD_GAP) / 4;
  return across >= MODE_CARD_MIN_WIDTH * Math.max(1, textScale) ? 4 : 2;
}

/** Reserve 144pt for two 60pt swatches, the gap and card padding. At larger text
 * sizes allow seven em for names such as Catppuccin, plus the card and label padding. */
export function themeCardColumns(rowWidth: number, baseFontSize: number, fontScale: number): 1 | 2 {
  const minWidth = Math.max(144, 24 + 7 * baseFontSize * fontScale);
  return (rowWidth - THEME_CARD_GAP) / 2 >= minWidth ? 2 : 1;
}
