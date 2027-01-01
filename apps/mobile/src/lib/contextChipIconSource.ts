import type { ContextChipIconRef } from "./composerChipPresentation";
import {
  CLOSED_BRAND_CHIP_ICONS,
  CONTEXT_CHIP_ICON_SOURCES,
  GENERIC_MODEL_CHIP_ICON,
  MODEL_MAKER_CHIP_ICONS,
  PROVIDER_CHIP_ICONS,
} from "./contextChipIcons.generated";
import { markdownFileIconSource, markdownIconAssetUri } from "./markdownFileIcons";
import { selectModelChipLogo, type ChipModel } from "./modelChipLogo";

export function contextChipIconSource(icon: ContextChipIconRef) {
  return icon.kind === "chip"
    ? CONTEXT_CHIP_ICON_SOURCES[icon.name]
    : markdownFileIconSource(icon.name);
}

export function contextChipIconUri(icon: ContextChipIconRef): string | null {
  return markdownIconAssetUri(contextChipIconSource(icon)) ?? null;
}

export function modelChipIcon(model: ChipModel, textColor: string) {
  return selectModelChipLogo(model, textColor, {
    maker: MODEL_MAKER_CHIP_ICONS,
    brand: CLOSED_BRAND_CHIP_ICONS,
    generic: GENERIC_MODEL_CHIP_ICON,
    provider: PROVIDER_CHIP_ICONS,
    fallback: { source: CONTEXT_CHIP_ICON_SOURCES.bot, tintsIcon: true },
  });
}
