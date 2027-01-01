import { expect, it } from "vite-plus/test";

import { resolveMobileStageLabel } from "./mobileBranding";

it.each([
  ["development", "Dev"],
  ["preview", "Nightly"],
  ["nightly", "Nightly"],
  ["canary", "Canary"],
  ["production", null],
  [undefined, null],
  ["unknown", null],
])("maps variant %j to stage label %j", (variant, expected) => {
  expect(resolveMobileStageLabel(variant)).toBe(expected);
});
