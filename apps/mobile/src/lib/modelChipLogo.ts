import { modelIcon } from "@noli/client-runtime/model-maker-icon";
import { closedBrand, modelMaker } from "@noli/shared/model";
import type { LogoChipIcon } from "./contextChipIcons.generated";
import { isDarkThemeColor } from "./mobileTheme";
import { isThirdPartyMediaUrl } from "./thirdPartyMedia";

export interface ChipModel {
  readonly driver: string;
  readonly source: string;
  readonly slug?: string | undefined;
  readonly iconUrl?: string | undefined;
}

type Logos = Readonly<Record<string, LogoChipIcon>>;

// ACP registry icons are SVG, which native chips cannot decode. A third-party host's image would
// be a request from the phone (section 10.1 of .noli-port/PORT-PLAN.md), so only inline ones load.
const isRasterIconUrl = (url: string | undefined): url is string =>
  url !== undefined && url !== "" && !/\.svg(?:$|[?#])/iu.test(url) && !isThirdPartyMediaUrl(url);

/**
 * The model's own icon (`modelIcon`), else its provider's raster image, else the provider's bundled
 * logo, else a generic glyph; colored logos carry an accent. `textColor` is the text around the
 * chip: dark text means a light surface, whatever the theme (the user bubble can be the opposite).
 */
export function selectModelChipLogo(
  model: ChipModel,
  textColor: string,
  logos: {
    readonly maker: Logos;
    readonly brand: Logos;
    readonly generic: LogoChipIcon;
    readonly provider: Logos;
    readonly fallback: LogoChipIcon;
  },
): Omit<LogoChipIcon, "light"> {
  // The native editor and transcript both carry model:<instance>/<slug>.
  const slug = model.slug ?? model.source.replace(/^model:[^/]*\//, "");
  const maker = modelMaker(slug);
  const brand = closedBrand(slug);
  const ownIcon =
    modelIcon(slug, model.driver) &&
    ((maker && logos.maker[maker]) || (brand && logos.brand[brand]) || logos.generic);
  if (!ownIcon && isRasterIconUrl(model.iconUrl)) {
    return { source: { uri: model.iconUrl }, tintsIcon: false };
  }
  const icon = ownIcon ?? logos.provider[model.driver] ?? logos.fallback;
  return icon.light && isDarkThemeColor(textColor)
    ? { ...icon.light, tintsIcon: icon.tintsIcon }
    : icon;
}
