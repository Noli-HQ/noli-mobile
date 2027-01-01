import * as NodeFS from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { CHIP_ICON_FINGERPRINT } from "../../scripts/chip-icon-tables.mjs";
import { selectModelChipLogo } from "./modelChipLogo";

const logo = (name: string) => ({ source: { uri: name }, tintsIcon: false, accent: "#111111" });
const logos = {
  provider: { opencode: logo("opencode"), claudeAgent: logo("claudeAgent") },
  maker: {
    nvidia: logo("nvidia"),
    qwen: { ...logo("qwen"), light: { source: { uri: "qwen-light" }, accent: "#222222" } },
  },
  brand: { claude: logo("claude") },
  generic: logo("generic"),
  fallback: logo("bot"),
};
const chip = (driver: string, slug: string, textColor = "#ffffff") =>
  selectModelChipLogo({ driver, slug, source: `model:work/${slug}` }, textColor, logos);

describe("model chip icons", () => {
  it("shows what the model's icon shows", () => {
    expect(chip("opencode", "nvidia/LocateAnything-3B").source).toEqual({ uri: "nvidia" });
    expect(chip("opencode", "claude-opus-5-6").source).toEqual({ uri: "claude" });
    expect(chip("opencode", "newmodel-3-27b-it").source).toEqual({ uri: "generic" });
    expect(chip("claudeAgent", "claude-opus-5-6").source).toEqual({ uri: "claudeAgent" });
    expect(chip("unknown", "newmodel-3-27b-it").source).toEqual({ uri: "bot" });
    const source = "model:work/nvidia/LocateAnything-3B";
    expect(selectModelChipLogo({ driver: "opencode", source }, "#ffffff", logos).source).toEqual({
      uri: "nvidia",
    });
  });

  it("matches the surface the chip sits on", () => {
    expect(chip("opencode", "qwen3-32b", "#ffffff")).toMatchObject({ source: { uri: "qwen" } });
    expect(chip("opencode", "qwen3-32b", "#000000")).toEqual({
      source: { uri: "qwen-light" },
      accent: "#222222",
      tintsIcon: false,
    });
  });

  // Fails when a Noli bump changes a logo: run `pnpm sync:chip-icons` in apps/mobile.
  it("has images of the current logos", () => {
    const generated = NodeFS.readFileSync(
      new URL("./contextChipIcons.generated.ts", import.meta.url),
      "utf8",
    );
    expect(/^\/\/ Icons: (\w+)$/m.exec(generated)?.[1]).toBe(CHIP_ICON_FINGERPRINT);
  });
});
