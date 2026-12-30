import { describe, expect, it } from "vite-plus/test";

import { inlineFavicon } from "./inlineFavicon";

describe("inlineFavicon", () => {
  const light = "data:image/png;base64,AA==";
  const dark = "data:image/png;base64,BB==";

  it("draws the inline image for the appearance, else the light one", () => {
    expect(inlineFavicon({ light, dark }, "dark")).toBe(dark);
    expect(inlineFavicon({ light, dark }, "light")).toBe(light);
    expect(inlineFavicon({ light }, "dark")).toBe(light);
  });

  it("never answers with an address to fetch", () => {
    const remote = "https://example.com/favicon.ico";
    expect(inlineFavicon({ light: remote, dark: remote }, "dark")).toBeNull();
    expect(inlineFavicon({ light, dark: remote }, "dark")).toBe(light);
    expect(inlineFavicon({}, "light")).toBeNull();
  });
});
