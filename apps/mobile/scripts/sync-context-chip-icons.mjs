import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import { CHIP_ICON_FINGERPRINT, CHIP_ICON_TABLES } from "./chip-icon-tables.mjs";

const scriptDirectory = NodePath.dirname(NodeURL.fileURLToPath(import.meta.url));
const appDirectory = NodePath.resolve(scriptDirectory, "..");
const repositoryRoot = NodePath.resolve(appDirectory, "../..");
const outputDirectory = NodePath.join(appDirectory, "assets/context-chip-icons");
const generatedModulePath = NodePath.join(appDirectory, "src/lib/contextChipIcons.generated.ts");

// Install Noli's web and scripts dependencies to refresh the bundled PNGs.
const requireFromWeb = NodeModule.createRequire(
  NodePath.join(repositoryRoot, "noli/apps/web/package.json"),
);
const requireFromScripts = NodeModule.createRequire(
  NodePath.join(repositoryRoot, "noli/scripts/package.json"),
);
const sharp = requireFromScripts("sharp");
const lucideIconsDirectory = NodePath.join(
  NodePath.dirname(requireFromWeb.resolve("lucide-react/package.json")),
  "dist/esm/icons",
);
const webChipSource = NodeFS.readFileSync(
  NodePath.join(repositoryRoot, "noli/apps/web/src/components/composerInlineChip.ts"),
  "utf8",
);
const skillSvg = webChipSource.match(/SKILL_CHIP_ICON_SVG = `([\s\S]*?)`;/)?.[1];

if (!skillSvg) {
  throw new Error(
    "Could not read SKILL_CHIP_ICON_SVG from apps/web/src/components/composerInlineChip.ts",
  );
}

const lucideIcons = [
  "bot",
  "circle-check",
  "circle-dashed",
  "circle-dot",
  "circle-slash",
  "film",
  "git-merge",
  "git-pull-request-arrow",
  "git-pull-request-closed",
  "git-pull-request-draft",
  "image",
  "message-circle",
  "messages-square",
  "mouse-pointer-click",
  "server",
  "terminal",
];

async function lucideSvg(name) {
  const module = await import(
    NodeURL.pathToFileURL(NodePath.join(lucideIconsDirectory, `${name}.js`)).href
  );
  const body = module.__iconNode
    .map(([tag, { key: _key, ...attributes }]) => {
      const attributeText = Object.entries(attributes)
        .map(([attribute, value]) => `${attribute}="${value}"`)
        .join(" ");
      return `<${tag} ${attributeText}/>`;
    })
    .join("");
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}

async function renderIcon(token, svg) {
  const sized = svg
    .replace(/^<svg[^>]*?>/, (tag) =>
      tag
        .replace(/ (?:width|height)="[^"]*"/g, "")
        .replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" '),
    )
    .replaceAll("currentColor", "#ffffff");
  await sharp(Buffer.from(sized), { density: 72 * (64 / 24) })
    .resize(64, 64)
    .png()
    .toFile(NodePath.join(outputDirectory, `${token}.png`));
}

NodeFS.rmSync(outputDirectory, { recursive: true, force: true });
NodeFS.mkdirSync(outputDirectory, { recursive: true });

for (const name of lucideIcons) {
  await renderIcon(name, await lucideSvg(name));
}
await renderIcon("skill", skillSvg);

// Provider and maker logos, so a model chip can show what the model menu shows. Native chips take
// images, not SVG. Logos that swap between black and white per theme take the text color, like the
// chip; colored logos keep their colors and lend the chip their main color as its accent, with a
// second image for light surfaces where their colors differ there.
const providerSvg = (viewBox, paths) =>
  `<svg viewBox="${viewBox}" fill="none">${paths
    .map(
      (path) =>
        `<path d="${path.d}" fill="${path.fill}" fill-opacity="${path.opacity ?? 1}"${
          path.fillRule ? ` fill-rule="${path.fillRule}" clip-rule="${path.fillRule}"` : ""
        }/>`,
    )
    .join("")}</svg>`;
// Black, white and the near-grays some logos use for them.
const isNeutral = (hex) => {
  const channels = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));
  return Math.max(...channels) - Math.min(...channels) <= 8;
};

async function renderLogo(token, icon) {
  const fills = icon.paths.map((path) => path.fill ?? icon.fill);
  const swaps = (fill) => fill.light.toLowerCase() !== fill.dark.toLowerCase();
  const render = (name, pathStyle) =>
    renderIcon(
      name,
      providerSvg(
        icon.viewBox,
        icon.paths.map((path, index) => ({
          d: path.d,
          fillRule: path.fillRule,
          ...pathStyle(path, fills[index]),
        })),
      ),
    );
  if (swaps(icon.fill) && fills.every((fill) => isNeutral(fill.light) && isNeutral(fill.dark))) {
    // A tint flattens color, so a logo's secondary shapes keep their contrast through alpha.
    await render(token, (path) => ({ fill: "#ffffff", opacity: path.fill ? 0.4 : 1 }));
    return { token, tintsIcon: true };
  }
  const accentOn = (theme) => (isNeutral(icon.fill[theme]) ? undefined : icon.fill[theme]);
  await render(token, (_path, fill) => ({ fill: fill.dark }));
  const logo = { token, tintsIcon: false, accent: accentOn("dark") };
  if (!fills.some(swaps)) return logo;
  await render(`${token}-light`, (_path, fill) => ({ fill: fill.light }));
  return { ...logo, light: { token: `${token}-light`, accent: accentOn("light") } };
}

// An icon two tables share gets one image.
const renderedLogos = new Map();
async function renderLogos(prefix, icons) {
  const logos = [];
  for (const [key, icon] of Object.entries(icons).toSorted(([left], [right]) =>
    left.localeCompare(right),
  )) {
    const logo = renderedLogos.get(icon) ?? (await renderLogo(`${prefix}-${key}`, icon));
    renderedLogos.set(icon, logo);
    logos.push([key, logo]);
  }
  return logos;
}

const providerLogos = await renderLogos("provider", CHIP_ICON_TABLES.provider);
const makerLogos = await renderLogos("maker", CHIP_ICON_TABLES.maker);
const brandLogos = await renderLogos("brand", CHIP_ICON_TABLES.brand);
// Gray stands for no maker, so unlike a logo's color it does not tint the chip's text.
const genericLogo = await renderLogo("model-generic", CHIP_ICON_TABLES.generic);
const genericModelLogo = {
  token: genericLogo.token,
  tintsIcon: genericLogo.tintsIcon,
  ...(genericLogo.light ? { light: { token: genericLogo.light.token } } : {}),
};

const tokens = [...lucideIcons, "skill"].sort();
const generatedSource = `import type { ImageSourcePropType } from "react-native";\n\n// Icons: ${CHIP_ICON_FINGERPRINT}\nexport const CONTEXT_CHIP_ICON_SOURCES = {\n${tokens
  .map(
    (token) =>
      `  ${/^\w+$/.test(token) ? token : `"${token}"`}: require("../../assets/context-chip-icons/${token}.png"),`,
  )
  .join("\n")}\n} as const satisfies Readonly<Record<string, ImageSourcePropType>>;\n`;
const logoSource = ({ token, accent }) =>
  `source: require("../../assets/context-chip-icons/${token}.png"),${accent ? ` accent: "${accent}",` : ""}`;
const logoObject = (logo) =>
  `{\n    ${logoSource(logo)}\n    tintsIcon: ${logo.tintsIcon},\n${
    logo.light ? `    light: { ${logoSource(logo.light)} },\n` : ""
  }  }`;
const logoEntries = (logos) =>
  logos.map(([key, logo]) => `  ${JSON.stringify(key)}: ${logoObject(logo)},`).join("\n");
const logosSource = `
export interface LogoChipIcon {
  readonly source: ImageSourcePropType;
  readonly tintsIcon: boolean;
  readonly accent?: string;
  /** Replaces the image and accent on a light surface. */
  readonly light?: { readonly source: ImageSourcePropType; readonly accent?: string };
}

export const PROVIDER_CHIP_ICONS: Readonly<Record<string, LogoChipIcon>> = {
${logoEntries(providerLogos)}
  antigravity: {
    source: require("../../assets/antigravity.png"),
    accent: "#5b87bf",
    tintsIcon: false,
  },
};

/** Keyed by \`ModelMaker\`. */
export const MODEL_MAKER_CHIP_ICONS: Readonly<Record<string, LogoChipIcon>> = {
${logoEntries(makerLogos)}
};

/** Keyed by \`ClosedBrand\`, for its models where the provider runs any maker's models. */
export const CLOSED_BRAND_CHIP_ICONS: Readonly<Record<string, LogoChipIcon>> = {
${logoEntries(brandLogos)}
};

/** For a model whose maker has no mark, where its provider runs any maker's models. */
export const GENERIC_MODEL_CHIP_ICON: LogoChipIcon = ${logoObject(genericModelLogo)};
`;
NodeFS.writeFileSync(generatedModulePath, generatedSource + logosSource);
// The entries are written on one line each; the formatter breaks the long ones.
NodeChildProcess.execFileSync("vp", ["fmt", generatedModulePath], { stdio: "inherit" });
