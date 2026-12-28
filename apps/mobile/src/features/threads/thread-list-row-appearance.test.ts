import { describe, expect, it } from "vite-plus/test";

import { DEFAULT_MOBILE_THEME_ID, getMobileThemeVariables } from "../../lib/mobileTheme";
import { getThreadListRowAppearance as iosAppearance } from "./thread-list-row-appearance";
import { getThreadListRowAppearance as androidAppearance } from "./thread-list-row-appearance.android";

const theme = getMobileThemeVariables(DEFAULT_MOBILE_THEME_ID, "dark");
const cases = [
  [false, false],
  [false, true],
  [true, false],
  [true, true],
] as const;

describe("the open thread's lit rule", () => {
  it("marks the open row in the side bar on iOS, and the open row anywhere on Android", () => {
    expect(
      cases.map(([sidebar, selected]) => iosAppearance(theme, sidebar, selected).openRule),
    ).toEqual([false, false, false, true]);
    expect(
      cases.map(([sidebar, selected]) => androidAppearance(theme, sidebar, selected).openRule),
    ).toEqual([false, true, false, true]);
  });

  it("is drawn as a view, so no row style carries a shadow Android 8 and 9 would drop", () => {
    for (const appearance of [iosAppearance, androidAppearance]) {
      for (const [sidebar, selected] of cases) {
        const { style, cardStyle } = appearance(theme, sidebar, selected);
        expect(style?.boxShadow).toBeUndefined();
        expect(cardStyle?.boxShadow).toBeUndefined();
      }
    }
  });
});
