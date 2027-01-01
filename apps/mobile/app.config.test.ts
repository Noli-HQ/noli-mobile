import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodeURL from "node:url";
import * as NodeZlib from "node:zlib";
import { EVERGRUV_THEME } from "@noli/shared/themePalettes";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { CHROME_FONT_FAMILIES, INTER_FONT_FAMILIES } from "./src/lib/fontNames";

// Keep config parsing independent of local env files and build credentials.
vi.mock("../../scripts/lib/public-config.ts", () => ({
  loadRepoEnv: () => ({
    APP_VARIANT: process.env.APP_VARIANT,
    NOLI_STORE_BUILD_NUMBER: process.env.NOLI_STORE_BUILD_NUMBER,
    NOLI_PRERELEASE_VERSION: process.env.NOLI_PRERELEASE_VERSION,
  }),
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

async function loadConfig(
  variant: string | undefined,
  extraEnv: Readonly<Record<string, string | undefined>> = {},
) {
  vi.resetModules();
  vi.unstubAllEnvs();
  vi.stubEnv("APP_VARIANT", variant);
  vi.stubEnv("NOLI_STORE_BUILD_NUMBER", extraEnv.NOLI_STORE_BUILD_NUMBER ?? "");
  vi.stubEnv("NOLI_PRERELEASE_VERSION", extraEnv.NOLI_PRERELEASE_VERSION ?? "");
  return (await import("./app.config.ts")).default;
}

it.each(["prod"])("rejects APP_VARIANT=%j before selecting production IDs", async (value) => {
  await expect(loadConfig(value)).rejects.toThrow(
    "APP_VARIANT must be development, preview, nightly, canary, or production.",
  );
});

it.each([
  [undefined, "production", "Noli", "noli", "codes.noli.mobile"],
  ["production", "production", "Noli", "noli", "codes.noli.mobile"],
  ["development", "development", "Noli Dev", "noli-dev", "codes.noli.mobile.dev"],
  ["preview", "preview", "Noli Preview", "noli-preview", "codes.noli.mobile.preview"],
  ["nightly", "nightly", "Noli Nightly", "noli-nightly", "codes.noli.mobile.nightly"],
  ["canary", "canary", "Noli Canary", "noli-canary", "codes.noli.mobile.canary"],
])(
  "isolates identifiers, schemes, share extensions, and app groups for APP_VARIANT=%j",
  async (value, expectedVariant, appName, scheme, identifier) => {
    const config = await loadConfig(value);
    expect(config.name).toBe(appName);
    expect(config.scheme).toBe(scheme);
    expect(config.extra?.appVariant).toBe(expectedVariant);
    expect(config.ios?.bundleIdentifier).toBe(identifier);
    expect(config.android?.package).toBe(identifier);
    expect(config.ios?.entitlements?.["keychain-access-groups"]).toEqual([
      `$(AppIdentifierPrefix)${identifier}`,
    ]);
    const sharing = config.plugins?.find(
      (plugin) => Array.isArray(plugin) && plugin[0] === "expo-sharing",
    ) as [string, { ios: { extensionBundleIdentifier: string; appGroupId: string } }] | undefined;
    expect(sharing?.[1].ios.extensionBundleIdentifier).toBe(`${identifier}.expo-sharing-extension`);
    expect(sharing?.[1].ios.appGroupId).toBe(`group.${identifier}`);
    // Nothing is hosted for the phone: no verified links and no associated domains.
    expect(config.ios?.associatedDomains).toBeUndefined();
    expect(config.android?.intentFilters).toBeUndefined();
  },
);

it("numbers store builds from the version, within what both stores accept", async () => {
  const {
    APP_VERSION,
    PRERELEASE_BUILD_NUMBER_MIN,
    STORE_BUILD_NUMBER_MAX,
    prereleaseBuildNumber,
    resolveStoreBuildNumber,
    storeBuildNumber,
  } = await import("./app.config.ts");
  expect(storeBuildNumber("0.2.0")).toBe(200);
  expect(storeBuildNumber("1.12.3")).toBe(11203);
  expect(storeBuildNumber(APP_VERSION)).toBeLessThan(PRERELEASE_BUILD_NUMBER_MIN);
  expect(() => storeBuildNumber("0.0.0")).toThrow("outside the stores");
  expect(() => storeBuildNumber("210001.0.0")).toThrow("outside the stores");
  expect(() => storeBuildNumber("0.100.0")).toThrow("major.minor.patch");

  expect(prereleaseBuildNumber(1, 1)).toBe(1_000_000_101);
  expect(prereleaseBuildNumber(42, 1)).toBe(1_000_004_201);
  expect(prereleaseBuildNumber(42, 2)).toBeGreaterThan(prereleaseBuildNumber(42, 1));
  expect(prereleaseBuildNumber(43, 1)).toBeGreaterThan(prereleaseBuildNumber(42, 99));
  expect(() => prereleaseBuildNumber(0, 1)).toThrow("positive integer");
  expect(() => prereleaseBuildNumber(1, 0)).toThrow("1 to 99");
  expect(() => prereleaseBuildNumber(1, 100)).toThrow("1 to 99");
  expect(() => prereleaseBuildNumber(11_000_000, 1)).toThrow(String(STORE_BUILD_NUMBER_MAX));

  expect(resolveStoreBuildNumber("nightly", APP_VERSION, undefined)).toBe(
    storeBuildNumber(APP_VERSION),
  );
  expect(resolveStoreBuildNumber("canary", APP_VERSION, "1000004201")).toBe(1_000_004_201);
  expect(() => resolveStoreBuildNumber("production", APP_VERSION, "1000004201")).toThrow(
    "only supported for nightly and canary",
  );
  expect(() => resolveStoreBuildNumber("development", APP_VERSION, "1000004201")).toThrow(
    "only supported for nightly and canary",
  );
  expect(() => resolveStoreBuildNumber("preview", APP_VERSION, "1000004201")).toThrow(
    "only supported for nightly and canary",
  );
  expect(() => resolveStoreBuildNumber("nightly", APP_VERSION, "999999999")).toThrow(
    `between ${PRERELEASE_BUILD_NUMBER_MIN} and ${STORE_BUILD_NUMBER_MAX}`,
  );
  expect(() => resolveStoreBuildNumber("canary", APP_VERSION, "2100000001")).toThrow(
    `between ${PRERELEASE_BUILD_NUMBER_MIN} and ${STORE_BUILD_NUMBER_MAX}`,
  );
  expect(() => resolveStoreBuildNumber("nightly", APP_VERSION, "1000004201.5")).toThrow(
    "positive integer",
  );
});

it("applies prerelease store build numbers and display versions only to nightly and canary", async () => {
  const { APP_VERSION } = await import("./app.config.ts");
  const nightly = await loadConfig("nightly", {
    NOLI_STORE_BUILD_NUMBER: "1000004201",
    NOLI_PRERELEASE_VERSION: `${APP_VERSION}-nightly.20270101.42`,
  });
  expect(nightly.version).toBe(APP_VERSION);
  expect(nightly.ios?.buildNumber).toBe("1000004201");
  expect(nightly.android?.versionCode).toBe(1_000_004_201);
  expect(nightly.extra?.prereleaseVersion).toBe(`${APP_VERSION}-nightly.20270101.42`);

  const canary = await loadConfig("canary", {
    NOLI_STORE_BUILD_NUMBER: "1000004301",
    NOLI_PRERELEASE_VERSION: `${APP_VERSION}-canary.20270101.43`,
  });
  expect(canary.version).toBe(APP_VERSION);
  expect(canary.ios?.buildNumber).toBe("1000004301");
  expect(canary.android?.versionCode).toBe(1_000_004_301);
  expect(canary.extra?.prereleaseVersion).toBe(`${APP_VERSION}-canary.20270101.43`);

  await expect(loadConfig("production", { NOLI_STORE_BUILD_NUMBER: "1000004201" })).rejects.toThrow(
    "only supported for nightly and canary",
  );
  await expect(
    loadConfig("production", {
      NOLI_PRERELEASE_VERSION: `${APP_VERSION}-nightly.20270101.42`,
    }),
  ).rejects.toThrow("only supported for nightly and canary");
  await expect(
    loadConfig("nightly", {
      NOLI_PRERELEASE_VERSION: `${APP_VERSION}-canary.20270101.42`,
    }),
  ).rejects.toThrow(`must start with "${APP_VERSION}-nightly."`);
  await expect(
    loadConfig("canary", {
      NOLI_PRERELEASE_VERSION: "0.0.1-canary.20270101.42",
    }),
  ).rejects.toThrow(`must start with "${APP_VERSION}-canary."`);
});

it("paints the splash on Evergruv's canvas in light and dark", async () => {
  const config = await loadConfig(undefined);
  const splash = config.plugins?.find(
    (plugin) => Array.isArray(plugin) && plugin[0] === "expo-splash-screen",
  ) as [string, { backgroundColor: string; dark: { backgroundColor: string } }] | undefined;
  expect(splash?.[1].backgroundColor).toBe(EVERGRUV_THEME.colors.canvas);
  expect(splash?.[1].dark.backgroundColor).toBe(EVERGRUV_THEME.variants?.dark?.canvas);
});

/** The PostScript name (name ID 6) of a TrueType font, the name iOS resolves a family by. */
function postScriptName(path: string): string {
  const data = NodeFS.readFileSync(path);
  const tables = data.readUInt16BE(4);
  for (let index = 0; index < tables; index++) {
    const record = 12 + 16 * index;
    if (data.toString("latin1", record, record + 4) !== "name") continue;
    const table = data.readUInt32BE(record + 8);
    const count = data.readUInt16BE(table + 2);
    const strings = table + data.readUInt16BE(table + 4);
    for (let entry = 0; entry < count; entry++) {
      const at = table + 6 + 12 * entry;
      if (data.readUInt16BE(at) !== 3 || data.readUInt16BE(at + 6) !== 6) continue;
      const start = strings + data.readUInt16BE(at + 10);
      const bytes = data.subarray(start, start + data.readUInt16BE(at + 8));
      return bytes.swap16().toString("utf16le");
    }
  }
  throw new Error(`no PostScript name in ${path}`);
}

it("registers every face the app asks for, under the name the face carries", async () => {
  const config = await loadConfig(undefined);
  const plugin = config.plugins?.find(
    (entry) => Array.isArray(entry) && entry[0] === "expo-font",
  ) as
    | [string, { ios: { fonts: string[] }; android: { fonts: Array<{ fontFamily: string }> } }]
    | undefined;
  const families = [...Object.values(INTER_FONT_FAMILIES), ...Object.values(CHROME_FONT_FAMILIES)];
  const android = plugin![1].android.fonts.map((font) => font.fontFamily);
  const require = NodeModule.createRequire(new URL("./package.json", import.meta.url));
  const ios = plugin![1].ios.fonts.map((path) =>
    postScriptName(
      path.startsWith("./") ? new URL(path, import.meta.url).pathname : require.resolve(path),
    ),
  );
  for (const family of families) {
    expect(android, family).toContain(family);
    expect(ios, family).toContain(family);
  }

  const css = NodeFS.readFileSync(new URL("./global.css", import.meta.url), "utf8");
  expect(css).toContain(`--font-sans: "${INTER_FONT_FAMILIES.regular}";`);
  expect(css).toContain(`--font-medium: "${INTER_FONT_FAMILIES.medium}";`);
  expect(css).toContain(`--noli-font-semibold: "${INTER_FONT_FAMILIES.semibold}";`);
  expect(css).toContain(`--font-bold: "${INTER_FONT_FAMILIES.bold}";`);
  expect(css).toContain(`--font-chrome: "${CHROME_FONT_FAMILIES.regular}";`);
  expect(css).toContain(`--noli-font-chrome-medium: "${CHROME_FONT_FAMILIES.medium}";`);
  expect(css).toContain(`--noli-font-chrome-bold: "${CHROME_FONT_FAMILIES.bold}";`);
});

it("names Android font resources in the native styles as expo-font registers them", () => {
  const require = NodeModule.createRequire(new URL("./package.json", import.meta.url));
  // expo-font's own naming; its package exports do not list the plugin's helpers.
  const utils = new URL(
    "plugin/build/utils.js",
    NodeURL.pathToFileURL(require.resolve("expo-font/package.json")),
  );
  const { toValidAndroidResourceName } = require(NodeURL.fileURLToPath(utils)) as {
    toValidAndroidResourceName: (value: string) => string;
  };
  const registered = new Set(
    [...Object.values(INTER_FONT_FAMILIES), ...Object.values(CHROME_FONT_FAMILIES)].map(
      (family) => `xml_${toValidAndroidResourceName(family)}`,
    ),
  );
  for (const plugin of ["withAndroidModernAlertDialog.cjs", "withAndroidModernPopupMenu.cjs"]) {
    const source = NodeFS.readFileSync(new URL(`./plugins/${plugin}`, import.meta.url), "utf8");
    const used = [...source.matchAll(/@font\/([a-z0-9_]+)/g)].map((match) => match[1]);
    expect(used.length, plugin).toBeGreaterThan(0);
    for (const name of used) expect(registered, `${plugin}: ${name}`).toContain(name);
  }
});

/** One file of a gzipped tarball, such as Expo's prebuild template. */
function fileInTarball(tarball: Uint8Array, name: string): string {
  const tar = NodeZlib.gunzipSync(tarball);
  const text = (start: number, length: number) =>
    tar
      .subarray(start, start + length)
      .toString("utf8")
      .replace(/\0.*$/s, "");
  for (let offset = 0; offset + 512 <= tar.length;) {
    const path = [text(offset + 345, 155), text(offset, 100)].filter(Boolean).join("/");
    if (path === "") break;
    const size = Number.parseInt(text(offset + 124, 12).trim() || "0", 8);
    if (path.endsWith(name)) return text(offset + 512, size);
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  throw new Error(`${name} is not in the tarball`);
}

it("signs Android release builds with the project keystore, never the debug key", async () => {
  const config = await loadConfig(undefined);
  expect(config.plugins).toContain("./plugins/withAndroidReleaseSigning.cjs");
  const require = NodeModule.createRequire(new URL("./package.json", import.meta.url));
  const { withReleaseSigning } = require("./plugins/withAndroidReleaseSigning.cjs") as {
    withReleaseSigning: (gradle: string) => string;
  };
  // The template prebuild starts from, so an Expo upgrade that changes it fails here first.
  const template = fileInTarball(
    NodeFS.readFileSync(require.resolve("expo/template.tgz")),
    "android/app/build.gradle",
  );
  const signed = withReleaseSigning(template);
  const release = signed.slice(signed.indexOf("buildTypes {"));
  expect(release).toMatch(/release \{\n\s+signingConfig signingConfigs\.release/);
  expect(signed).toContain('System.getenv("NOLI_ANDROID_KEYSTORE")');
  expect(signed).toContain('tasks.matching { it.name == "preReleaseBuild" }');
  expect(withReleaseSigning(signed)).toBe(signed);
  expect(() => withReleaseSigning(template.replace("signingConfigs {", "signing {"))).toThrow(
    "no longer matches the Expo template",
  );
});

it("resolves Gradle's settings plugins from Google and Maven Central, never the plugin portal", async () => {
  const config = await loadConfig(undefined);
  expect(config.plugins).toContain("./plugins/withGradlePluginRepositories.cjs");
  const require = NodeModule.createRequire(new URL("./package.json", import.meta.url));
  const { withPluginRepositories } = require("./plugins/withGradlePluginRepositories.cjs") as {
    withPluginRepositories: (settings: string) => string;
  };
  const template = fileInTarball(
    NodeFS.readFileSync(require.resolve("expo/template.tgz")),
    "android/settings.gradle",
  );
  const settings = withPluginRepositories(template);
  expect(settings).toMatch(
    /^pluginManagement \{\n {2}repositories \{\n {4}google\(\)\n {4}mavenCentral\(\)\n {2}\}\n/,
  );
  expect(settings).not.toContain("gradlePluginPortal");
  expect(settings).toContain(
    'useModule("com.diffplug.spotless:spotless-plugin-gradle:${requested.version}")',
  );
  expect(withPluginRepositories(settings)).toBe(settings);
  expect(() => withPluginRepositories(`// header\n${template}`)).toThrow(
    "no longer matches the Expo template",
  );
  // Repositories declared elsewhere in the file are not the plugin block's.
  const later = `${template}\ndependencyResolutionManagement {\n  repositories {\n  }\n}\n`;
  expect(withPluginRepositories(later).endsWith("repositories {\n  }\n}\n")).toBe(true);
});

it("blocks the Android permissions only libraries ask for", async () => {
  const config = await loadConfig(undefined);
  expect(config.android?.blockedPermissions).toEqual([
    "android.permission.ACTIVITY_RECOGNITION",
    "android.permission.SYSTEM_ALERT_WINDOW",
    "android.permission.READ_EXTERNAL_STORAGE",
    "android.permission.WRITE_EXTERNAL_STORAGE",
    "com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE",
  ]);
});

it("drops the dev launcher's Bonjour service from store builds only", async () => {
  const plugin = "./plugins/withoutDevLauncherBonjour.cjs";
  expect((await loadConfig(undefined)).plugins?.[0]).toBe(plugin);
  expect((await loadConfig("production")).plugins).toContain(plugin);
  expect((await loadConfig("preview")).plugins).toContain(plugin);
  expect((await loadConfig("nightly")).plugins).toContain(plugin);
  expect((await loadConfig("canary")).plugins).toContain(plugin);
  expect((await loadConfig("development")).plugins).not.toContain(plugin);
  const require = NodeModule.createRequire(new URL("./package.json", import.meta.url));
  const { withoutDevLauncherService } = require(plugin) as {
    withoutDevLauncherService: (plist: Record<string, unknown>) => Record<string, unknown>;
  };
  const description = { NSLocalNetworkUsageDescription: "Noli connects directly" };
  expect(withoutDevLauncherService({ ...description, NSBonjourServices: ["_expo._tcp"] })).toEqual(
    description,
  );
  expect(
    withoutDevLauncherService({ ...description, NSBonjourServices: ["_expo._tcp", "_other._tcp"] }),
  ).toEqual({ ...description, NSBonjourServices: ["_other._tcp"] });
  expect(withoutDevLauncherService(description)).toEqual(description);
  expect(withoutDevLauncherService({ NSBonjourServices: ["_Expo._tcp."] })).toEqual({});
  // The Info.plist and entitlements prebuild writes, after every plugin's mods, as Expo's CLI resolves it.
  const resolvedIos = (variant: string) => {
    const output = NodeChildProcess.execFileSync(
      process.execPath,
      [require.resolve("expo/bin/cli"), "config", "--type", "introspect", "--json"],
      {
        cwd: NodeURL.fileURLToPath(new URL(".", import.meta.url)),
        env: { ...process.env, APP_VARIANT: variant },
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      },
    );
    return (
      JSON.parse(output) as {
        ios: {
          infoPlist: Record<string, unknown>;
          entitlements?: Record<string, unknown>;
        };
      }
    ).ios;
  };
  for (const variant of ["production", "preview", "nightly", "canary"] as const) {
    const ios = resolvedIos(variant);
    expect(ios.infoPlist.NSBonjourServices).toEqual(["_noli-mesh._tcp"]);
    expect(ios.entitlements?.["com.apple.developer.networking.multicast"]).toBeUndefined();
    expect(Object.keys(ios.infoPlist).filter((key) => key.startsWith("NSLocation"))).toEqual([]);
  }
  const devIos = resolvedIos("development");
  expect(devIos.infoPlist.NSBonjourServices).toHaveLength(2);
  expect(devIos.infoPlist.NSBonjourServices).toContain("_noli-mesh._tcp");
  expect(devIos.infoPlist.NSBonjourServices).toContain("_expo._tcp");
  expect(devIos.entitlements?.["com.apple.developer.networking.multicast"]).toBeUndefined();
  expect(Object.keys(devIos.infoPlist).filter((key) => key.startsWith("NSLocation"))).toEqual([]);
});

it("aligns the iOS share extension display name, marketing version, and build number with the app", () => {
  const require = NodeModule.createRequire(new URL("./package.json", import.meta.url));
  const withShareExtensionDisplayName = require("./plugins/withShareExtensionDisplayName.cjs") as (
    config: Record<string, unknown>,
  ) => {
    mods?: {
      ios?: {
        xcodeproj?: (cfg: Record<string, unknown>) => Record<string, unknown>;
      };
    };
  };
  const cfg = withShareExtensionDisplayName({
    name: "Noli Nightly",
    version: "0.2.5",
    ios: { buildNumber: "1000004201" },
  });
  const xcodeMod = cfg.mods?.ios?.xcodeproj;
  expect(xcodeMod).toBeTypeOf("function");
  const debugSettings: Record<string, string> = {
    INFOPLIST_KEY_CFBundleDisplayName: '"Old"',
    MARKETING_VERSION: "1.0",
    CURRENT_PROJECT_VERSION: "1",
  };
  const releaseSettings: Record<string, string> = {
    INFOPLIST_KEY_CFBundleDisplayName: '"Old"',
    MARKETING_VERSION: "1.0",
    CURRENT_PROJECT_VERSION: "1",
  };
  xcodeMod!({
    modResults: {
      hash: {
        project: {
          objects: {
            PBXNativeTarget: {
              EXT_ID: { name: "expo-sharing-extension", buildConfigurationList: "CFG_LIST" },
            },
            XCConfigurationList: {
              CFG_LIST: { buildConfigurations: [{ value: "DBG" }, { value: "REL" }] },
            },
            XCBuildConfiguration: {
              DBG: { buildSettings: debugSettings },
              REL: { buildSettings: releaseSettings },
            },
          },
        },
      },
    },
  });
  for (const settings of [debugSettings, releaseSettings]) {
    expect(settings.INFOPLIST_KEY_CFBundleDisplayName).toBe('"Noli Nightly"');
    expect(settings.MARKETING_VERSION).toBe('"0.2.5"');
    expect(settings.CURRENT_PROJECT_VERSION).toBe('"1000004201"');
  }
});
