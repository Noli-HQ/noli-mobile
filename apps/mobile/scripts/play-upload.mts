/**
 * Uploads an App Bundle to Google Play's `internal` or `alpha` testing track through the edits
 * flow; `production` stays a manual promotion in Play Console. `--dry-run` reads the bundle and
 * makes no request.
 *   PLAY_ACCESS_TOKEN=<token> node apps/mobile/scripts/play-upload.mts [--dry-run] [--variant <production|nightly|canary>] [--track <internal|alpha>] [--status <completed|draft>] [--version-code <integer>] <bundle.aab>
 */
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

import {
  VARIANT_METADATA,
  parseAppVersion,
  resolveStoreBuildNumber,
  storeBuildNumber,
} from "../variantConfig.ts";

const API = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications";
const UPLOAD_API =
  "https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications";
const APP_CONFIG_PATH = NodePath.resolve(
  NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)),
  "..",
  "app.config.ts",
);

export const TRACK = "internal";
export const ALLOWED_TRACKS = ["internal", "alpha"] as const;
export type PlayTrack = (typeof ALLOWED_TRACKS)[number];

export const ALLOWED_VARIANTS = ["production", "nightly", "canary"] as const;
export type PlayUploadVariant = (typeof ALLOWED_VARIANTS)[number];

export const ALLOWED_RELEASE_STATUSES = ["completed", "draft"] as const;
export type PlayReleaseStatus = (typeof ALLOWED_RELEASE_STATUSES)[number];

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface PlayUploadOptions {
  readonly packageName: string;
  readonly bundle: Uint8Array<ArrayBuffer>;
  /** The versionCode the bundle must carry; Play reports the one it read. */
  readonly versionCode: number;
  /** An OAuth access token with the androidpublisher scope. */
  readonly accessToken: string;
  readonly track?: PlayTrack;
  readonly releaseStatus?: PlayReleaseStatus;
  readonly fetch?: Fetch;
  readonly log?: (line: string) => void;
}

export type PlayUploadResult =
  | { readonly status: "released"; readonly editId: string; readonly versionCode: number }
  /** The track already had `onTrack`, this versionCode or a higher one. */
  | { readonly status: "already-on-track"; readonly onTrack: number };

function field(body: unknown, name: string): unknown {
  return typeof body === "object" && body !== null ? Reflect.get(body, name) : undefined;
}

export async function uploadToPlay(options: PlayUploadOptions): Promise<PlayUploadResult> {
  const track: PlayTrack = options.track ?? TRACK;
  const releaseStatus: PlayReleaseStatus = options.releaseStatus ?? "completed";
  if (!ALLOWED_TRACKS.includes(track)) {
    throw new Error(`Unsupported Play track ${JSON.stringify(track)}; use internal or alpha.`);
  }
  if (!ALLOWED_RELEASE_STATUSES.includes(releaseStatus)) {
    throw new Error(
      `Unsupported Play release status ${JSON.stringify(releaseStatus)}; use completed or draft.`,
    );
  }
  const fetcher: Fetch = options.fetch ?? ((url, init) => fetch(url, init));
  const log = options.log ?? (() => undefined);
  const app = `${API}/${encodeURIComponent(options.packageName)}`;
  const auth = { Authorization: `Bearer ${options.accessToken}` };

  /** One API call; a non-2xx status throws with Google's error body. */
  async function call(what: string, url: string, init: RequestInit): Promise<unknown> {
    const response = await fetcher(url, { ...init, headers: { ...auth, ...init.headers } });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`${what} failed: HTTP ${response.status}\n${text}`);
    }
    return text === "" ? null : (JSON.parse(text) as unknown);
  }

  const edit = await call("Opening an edit", `${app}/edits`, { method: "POST" });
  const editId = field(edit, "id");
  if (typeof editId !== "string" || editId === "") {
    throw new Error(`Opening an edit returned no edit id: ${JSON.stringify(edit)}`);
  }
  log(`Opened edit ${editId} for ${options.packageName}.`);
  const editUrl = `${app}/edits/${encodeURIComponent(editId)}`;
  try {
    const existingTrack = await call(`Reading the ${track} track`, `${editUrl}/tracks/${track}`, {
      method: "GET",
    });
    const onTrack = Math.max(
      0,
      ...trackVersionCodes(existingTrack).filter((code) => code >= options.versionCode),
    );
    // A re-run after a commit whose response was lost, or a newer tag released first.
    if (onTrack > 0) {
      log(
        `The ${track} track already has versionCode ${onTrack}; nothing to upload for ${options.versionCode}.`,
      );
      await fetcher(editUrl, { method: "DELETE", headers: auth }).catch(() => undefined);
      return { status: "already-on-track", onTrack };
    }
    const uploaded = await call(
      "Uploading the bundle",
      `${UPLOAD_API}/${encodeURIComponent(options.packageName)}/edits/${encodeURIComponent(editId)}/bundles?uploadType=media`,
      {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: new Blob([options.bundle]),
      },
    );
    const versionCode = field(uploaded, "versionCode");
    const sha256 = field(uploaded, "sha256");
    const expectedSha256 = NodeCrypto.createHash("sha256").update(options.bundle).digest("hex");
    if (sha256 !== expectedSha256) {
      throw new Error(
        `Play received a bundle with SHA-256 ${String(sha256)}, not the local ${expectedSha256}.`,
      );
    }
    if (versionCode !== options.versionCode) {
      throw new Error(
        `The bundle's versionCode is ${String(versionCode)}, not ${options.versionCode}.`,
      );
    }
    log(`Uploaded versionCode ${versionCode} (SHA-256 ${sha256}).`);
    await call(`Releasing to the ${track} track`, `${editUrl}/tracks/${track}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        track,
        releases: [{ versionCodes: [String(versionCode)], status: releaseStatus }],
      }),
    });
    await call("Committing the edit", `${editUrl}:commit`, { method: "POST" });
    log(`Committed: versionCode ${versionCode} is on the ${track} track (${releaseStatus}).`);
    return { status: "released", editId, versionCode };
  } catch (error) {
    // Best effort: an abandoned edit expires on its own, and the original failure is the one to
    // report.
    await fetcher(editUrl, { method: "DELETE", headers: auth }).catch(() => undefined);
    throw error;
  }
}

/** Every versionCode in any release on a track (Play sends them as strings). */
function trackVersionCodes(track: unknown): number[] {
  const releases = field(track, "releases");
  if (releases === undefined) return [];
  if (!Array.isArray(releases)) {
    throw new Error(`Play returned a track without a release list: ${JSON.stringify(track)}`);
  }
  return releases.flatMap((release: unknown) => {
    const codes = field(release, "versionCodes") ?? [];
    if (!Array.isArray(codes)) {
      throw new Error(`Play returned a release without versionCodes: ${JSON.stringify(release)}`);
    }
    return codes.map((code: unknown) => {
      const value = Number(code);
      if (!Number.isSafeInteger(value)) {
        throw new Error(
          `Play returned a versionCode that is not a number: ${JSON.stringify(code)}`,
        );
      }
      return value;
    });
  });
}

interface ParsedCliArgs {
  readonly dryRun: boolean;
  readonly variant: PlayUploadVariant;
  readonly track: PlayTrack;
  readonly releaseStatus: PlayReleaseStatus;
  readonly versionCodeArg: string | undefined;
  readonly bundlePath: string;
}

function parseArgs(argv: ReadonlyArray<string>): ParsedCliArgs | null {
  let dryRun = false;
  let variant: PlayUploadVariant | undefined;
  let track: PlayTrack | undefined;
  let releaseStatus: PlayReleaseStatus | undefined;
  let versionCodeArg: string | undefined;
  const positional: string[] = [];

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (arg === "--dry-run") {
      if (dryRun) return null;
      dryRun = true;
    } else if (arg === "--variant") {
      const value = argv[++index];
      if (
        variant !== undefined ||
        value === undefined ||
        !ALLOWED_VARIANTS.includes(value as PlayUploadVariant)
      ) {
        return null;
      }
      variant = value as PlayUploadVariant;
    } else if (arg === "--track") {
      const value = argv[++index];
      if (
        track !== undefined ||
        value === undefined ||
        !ALLOWED_TRACKS.includes(value as PlayTrack)
      ) {
        return null;
      }
      track = value as PlayTrack;
    } else if (arg === "--status") {
      const value = argv[++index];
      if (
        releaseStatus !== undefined ||
        value === undefined ||
        !ALLOWED_RELEASE_STATUSES.includes(value as PlayReleaseStatus)
      ) {
        return null;
      }
      releaseStatus = value as PlayReleaseStatus;
    } else if (arg === "--version-code") {
      const value = argv[++index];
      if (versionCodeArg !== undefined || value === undefined || value.trim() === "") {
        return null;
      }
      versionCodeArg = value.trim();
    } else if (arg.startsWith("-")) {
      return null;
    } else {
      positional.push(arg);
    }
  }

  if (positional.length !== 1) return null;
  const resolvedVariant: PlayUploadVariant = variant ?? "production";
  const resolvedTrack: PlayTrack = track ?? TRACK;
  const resolvedStatus: PlayReleaseStatus = releaseStatus ?? "completed";

  // Keep stable production uploads locked to the internal track, completed status, and
  // storeBuildNumber(APP_VERSION) — promotion to Play's production track stays manual.
  if (
    resolvedVariant === "production" &&
    (resolvedTrack !== "internal" || resolvedStatus !== "completed" || versionCodeArg !== undefined)
  ) {
    return null;
  }
  // Prerelease tracks must pass an explicit prerelease --version-code (never env fallback).
  if (resolvedVariant !== "production" && versionCodeArg === undefined) {
    return null;
  }

  return {
    dryRun,
    variant: resolvedVariant,
    track: resolvedTrack,
    releaseStatus: resolvedStatus,
    versionCodeArg,
    bundlePath: positional[0]!,
  };
}

const USAGE = `Usage: PLAY_ACCESS_TOKEN=<token> node apps/mobile/scripts/play-upload.mts [--dry-run] [--variant <production|nightly|canary>] [--track <internal|alpha>] [--status <completed|draft>] [--version-code <integer>] <bundle.aab>

Uploads a signed Android App Bundle to Google Play's internal or alpha testing track.
- Production (default) uploads ${VARIANT_METADATA.production.androidPackage} to the internal track as completed using storeBuildNumber(APP_VERSION).
- Nightly and canary require an explicit --version-code in the prerelease range and accept --track internal|alpha and --status completed|draft.
- Promotion to Google Play's production track stays manual in Play Console.
- --dry-run reads the bundle and prints what it would upload, with no token and no request.`;

export async function main(
  argv: ReadonlyArray<string>,
  env: Readonly<Record<string, string | undefined>> = process.env,
  fetcher?: Fetch,
): Promise<number> {
  const parsed = parseArgs(argv);
  const accessToken = env.PLAY_ACCESS_TOKEN ?? "";
  if (parsed === null || (!parsed.dryRun && accessToken === "")) {
    console.error(USAGE);
    return 2;
  }
  try {
    const appVersion = parseAppVersion(NodeFS.readFileSync(APP_CONFIG_PATH, "utf8"));
    const packageName = VARIANT_METADATA[parsed.variant].androidPackage;
    const versionCode =
      parsed.variant === "production"
        ? storeBuildNumber(appVersion)
        : resolveStoreBuildNumber(parsed.variant, appVersion, parsed.versionCodeArg);
    const bundle = NodeFS.readFileSync(parsed.bundlePath);
    if (parsed.dryRun) {
      const sha256 = NodeCrypto.createHash("sha256").update(bundle).digest("hex");
      console.log(
        `Dry run: would upload ${parsed.bundlePath} (${bundle.length} bytes, SHA-256 ${sha256}) as ${packageName} versionCode ${versionCode} to the ${parsed.track} track (${parsed.releaseStatus}).`,
      );
      return 0;
    }
    await uploadToPlay({
      packageName,
      bundle,
      versionCode,
      accessToken,
      track: parsed.track,
      releaseStatus: parsed.releaseStatus,
      ...(fetcher === undefined ? {} : { fetch: fetcher }),
      log: (line) => console.log(line),
    });
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

// Run as a script (paths compared through symlinks, such as macOS's /tmp).
if (
  process.argv[1] !== undefined &&
  NodeFS.realpathSync(process.argv[1]) ===
    NodeFS.realpathSync(NodeURL.fileURLToPath(import.meta.url))
) {
  process.exitCode = await main(process.argv.slice(2));
}
