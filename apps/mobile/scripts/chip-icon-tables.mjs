import * as NodeCrypto from "node:crypto";
import {
  CLOSED_BRAND_ICONS,
  GENERIC_MODEL_ICON,
  MODEL_MAKER_ICONS,
} from "@noli/client-runtime/model-maker-icon";
import { providerClients, xaiIcon } from "@noli/client-runtime/provider-clients";
import { agentMarks } from "../src/lib/providerMarks.ts";

const withIcon = (icons) => Object.fromEntries(Object.entries(icons).filter(([, icon]) => icon));

/** Every logo a model chip can show, from the tables the SVG icons come from. */
export const CHIP_ICON_TABLES = {
  provider: withIcon({
    ...Object.fromEntries(
      providerClients.definitions.map(({ driverKind, icon }) => [driverKind, icon]),
    ),
    ...agentMarks,
    grok: xaiIcon,
  }),
  // A maker without a mark has no entry: its models get the generic icon or their provider's logo.
  maker: withIcon(MODEL_MAKER_ICONS),
  brand: withIcon(CLOSED_BRAND_ICONS),
  generic: GENERIC_MODEL_ICON,
};

/** Written into the generated module, so a test can tell when its images are out of date. */
export const CHIP_ICON_FINGERPRINT = NodeCrypto.createHash("sha256")
  .update(JSON.stringify(CHIP_ICON_TABLES))
  .digest("hex");
