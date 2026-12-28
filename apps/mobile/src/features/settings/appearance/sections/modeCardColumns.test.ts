import { describe, expect, it } from "vite-plus/test";

import { DEFAULT_BASE_FONT_SIZE } from "../../../../lib/appearancePreferences";
import { modeCardColumns, themeCardColumns } from "./modeCardColumns";

const BODY = DEFAULT_BASE_FONT_SIZE;

describe("the appearance mode cards", () => {
  it("go two by two once a card would get under 80pt at the labels' text scale", () => {
    // 4 × 80 + 3 gaps of 8.
    expect(modeCardColumns(344, BODY, 1)).toBe(4);
    expect(modeCardColumns(343.5, BODY, 1)).toBe(2);
    // A 360dp phone's row, inside 20pt page padding.
    expect(modeCardColumns(320, BODY, 1)).toBe(2);
    // A 411dp phone's row, unless the OS or the app makes its text larger.
    expect(modeCardColumns(371, BODY, 1)).toBe(4);
    expect(modeCardColumns(371, BODY, 1.3)).toBe(2);
    expect(modeCardColumns(371, 22, 1)).toBe(2);
    // Smaller text never squeezes the cards below their least width.
    expect(modeCardColumns(343.5, BODY, 0.85)).toBe(2);
  });
});

describe("the built-in theme cards", () => {
  it("keeps each pair of swatches together even with smaller text", () => {
    expect(themeCardColumns(300, BODY, 1)).toBe(2);
    expect(themeCardColumns(299, BODY, 0.85)).toBe(1);
  });

  it("uses a full row when app or OS text sizing crowds the theme names", () => {
    expect(themeCardColumns(354, BODY, 1.3)).toBe(2);
    expect(themeCardColumns(354, 22, 1)).toBe(1);
    expect(themeCardColumns(354, BODY, 2)).toBe(1);
    expect(themeCardColumns(600, BODY, 2)).toBe(2);
  });
});
