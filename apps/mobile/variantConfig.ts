export type AppVariant = keyof typeof VARIANT_METADATA;
export type PrereleaseTrack = "nightly" | "canary";

export const VARIANT_METADATA = {
  development: {
    appName: "Noli Dev",
    scheme: "noli-dev",
    iosBundleIdentifier: "codes.noli.mobile.dev",
    androidPackage: "codes.noli.mobile.dev",
    iosScheme: "NoliDev",
  },
  preview: {
    appName: "Noli Preview",
    scheme: "noli-preview",
    iosBundleIdentifier: "codes.noli.mobile.preview",
    androidPackage: "codes.noli.mobile.preview",
    iosScheme: "NoliPreview",
  },
  nightly: {
    appName: "Noli Nightly",
    scheme: "noli-nightly",
    iosBundleIdentifier: "codes.noli.mobile.nightly",
    androidPackage: "codes.noli.mobile.nightly",
    iosScheme: "NoliNightly",
  },
  canary: {
    appName: "Noli Canary",
    scheme: "noli-canary",
    iosBundleIdentifier: "codes.noli.mobile.canary",
    androidPackage: "codes.noli.mobile.canary",
    iosScheme: "NoliCanary",
  },
  production: {
    appName: "Noli",
    scheme: "noli",
    iosBundleIdentifier: "codes.noli.mobile",
    androidPackage: "codes.noli.mobile",
    iosScheme: "Noli",
  },
} as const;

export const STORE_BUILD_NUMBER_MIN = 1;
/**
 * Prerelease store build numbers occupy [1_000_000_000, 2_100_000_000], disjoint from realistic
 * stable `storeBuildNumber(APP_VERSION)` values (which stay below 100_000_000 through 9999.99.99).
 */
export const PRERELEASE_BUILD_NUMBER_MIN = 1_000_000_000;
export const STORE_BUILD_NUMBER_MAX = 2_100_000_000;

export function isPrereleaseVariant(variant: AppVariant): variant is PrereleaseTrack {
  return variant === "nightly" || variant === "canary";
}

export function resolveAppVariant(value: string | undefined): AppVariant {
  switch (value) {
    case "development":
    case "preview":
    case "nightly":
    case "canary":
    case "production":
      return value;
    case undefined:
      return "production";
    default:
      throw new Error("APP_VARIANT must be development, preview, nightly, canary, or production.");
  }
}

/**
 * The store build number for a version: major * 10000 + minor * 100 + patch, so 0.2.0 is 200.
 * Android's versionCode and iOS's CFBundleVersion both use it. Each store refuses a number it has
 * already seen and Play refuses a lower one, so minor and patch stay below 100 and pre-release
 * versions have no number. (Old Noli Mobile's formula, kept for the existing store listings.)
 */
export function storeBuildNumber(version: string): number {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d?)\.(0|[1-9]\d?)$/.exec(version);
  if (!match) {
    throw new Error(
      `The app version must be major.minor.patch with minor and patch at most 99; got ${JSON.stringify(version)}.`,
    );
  }
  const [major, minor, patch] = match.slice(1).map(Number) as [number, number, number];
  const number = major * 10000 + minor * 100 + patch;
  // Both stores need at least 1, and Google Play's largest versionCode is 2100000000.
  if (number < STORE_BUILD_NUMBER_MIN || number > STORE_BUILD_NUMBER_MAX) {
    throw new Error(
      `${version} gives build number ${number}, outside the stores' ${STORE_BUILD_NUMBER_MIN} to ${STORE_BUILD_NUMBER_MAX}.`,
    );
  }
  return number;
}

/**
 * Strictly increasing integer store build number for nightly and canary prereleases:
 * `1_000_000_000 + runNumber * 100 + runAttempt`. Independent of `APP_VERSION` so force-pushing
 * `canary` to an older commit never produces a lower `versionCode` or `CFBundleVersion`.
 */
export function prereleaseBuildNumber(runNumber: number, runAttempt = 1): number {
  if (!Number.isSafeInteger(runNumber) || runNumber < 1) {
    throw new Error(`Prerelease run number must be a positive integer; got ${String(runNumber)}.`);
  }
  if (!Number.isSafeInteger(runAttempt) || runAttempt < 1 || runAttempt > 99) {
    throw new Error(
      `Prerelease run attempt must be an integer from 1 to 99; got ${String(runAttempt)}.`,
    );
  }
  const number = PRERELEASE_BUILD_NUMBER_MIN + runNumber * 100 + runAttempt;
  if (number > STORE_BUILD_NUMBER_MAX) {
    throw new Error(
      `Prerelease build number ${number} exceeds the stores' ${STORE_BUILD_NUMBER_MAX}.`,
    );
  }
  return number;
}

/**
 * Resolves the build number for a variant. Stable, development, and preview builds always use
 * `storeBuildNumber(version)` and refuse `NOLI_STORE_BUILD_NUMBER`. Nightly and canary accept an
 * explicit integer in `[PRERELEASE_BUILD_NUMBER_MIN, STORE_BUILD_NUMBER_MAX]`, falling back to
 * `storeBuildNumber(version)` for deterministic local prebuilds when unset.
 */
export function resolveStoreBuildNumber(
  variant: AppVariant,
  version: string,
  override: string | undefined,
): number {
  const baseNumber = storeBuildNumber(version);
  const trimmed = override?.trim();
  if (!trimmed) {
    return baseNumber;
  }
  if (!isPrereleaseVariant(variant)) {
    throw new Error(
      `NOLI_STORE_BUILD_NUMBER is only supported for nightly and canary variants, not ${variant}.`,
    );
  }
  if (baseNumber >= PRERELEASE_BUILD_NUMBER_MIN) {
    throw new Error(
      `Stable build number ${baseNumber} for ${version} overlaps the prerelease range (>= ${PRERELEASE_BUILD_NUMBER_MIN}).`,
    );
  }
  if (!/^[1-9]\d*$/.test(trimmed)) {
    throw new Error(
      `NOLI_STORE_BUILD_NUMBER must be a positive integer; got ${JSON.stringify(override)}.`,
    );
  }
  const parsed = Number(trimmed);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < PRERELEASE_BUILD_NUMBER_MIN ||
    parsed > STORE_BUILD_NUMBER_MAX
  ) {
    throw new Error(
      `NOLI_STORE_BUILD_NUMBER must be between ${PRERELEASE_BUILD_NUMBER_MIN} and ${STORE_BUILD_NUMBER_MAX}; got ${trimmed}.`,
    );
  }
  return parsed;
}

const PRERELEASE_IDENTIFIER_PATTERN = /^(?:0|[1-9]\d*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)$/;

/**
 * Validates an optional prerelease display version (e.g. `0.2.5-nightly.20270101.42`).
 * Only accepted for `nightly` and `canary`, and must match `${version}-${variant}.<identifiers>`.
 */
export function resolvePrereleaseVersion(
  variant: AppVariant,
  version: string,
  value: string | undefined,
): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  if (!isPrereleaseVariant(variant)) {
    throw new Error(
      `NOLI_PRERELEASE_VERSION is only supported for nightly and canary variants, not ${variant}.`,
    );
  }
  const prefix = `${version}-${variant}.`;
  if (!trimmed.startsWith(prefix)) {
    throw new Error(
      `NOLI_PRERELEASE_VERSION must start with ${JSON.stringify(prefix)}; got ${JSON.stringify(value)}.`,
    );
  }
  const suffix = trimmed.slice(prefix.length);
  const parts = suffix.split(".");
  if (
    suffix === "" ||
    parts.some((part) => part === "" || !PRERELEASE_IDENTIFIER_PATTERN.test(part))
  ) {
    throw new Error(
      `NOLI_PRERELEASE_VERSION has an invalid prerelease suffix; got ${JSON.stringify(value)}.`,
    );
  }
  return trimmed;
}

/** Parses `export const APP_VERSION = "..."` from `app.config.ts` source without evaluating Expo config. */
export function parseAppVersion(appConfigSource: string): string {
  const match = /^export const APP_VERSION = "([^"]+)";$/m.exec(appConfigSource);
  if (!match?.[1]) {
    throw new Error("APP_VERSION is not set in apps/mobile/app.config.ts.");
  }
  storeBuildNumber(match[1]);
  return match[1];
}
