# Noli Mobile

The app itself. The repository's [README](../../README.md) explains the layout and where this
folder comes from; it is built against Noli's packages in the `noli/` submodule.

It uses native modules, so Expo Go cannot run it; build a development client instead. Nothing is
built in Expo's cloud and nothing updates over the air: releases are built by this repository's
GitHub Actions with `xcodebuild` and Gradle.

## Building a development client

From the repository root:

```bash
pnpm install
pnpm native:prepare          # fetches Mesh Core once the noli-mesh module is in the tree
cd apps/mobile
npx expo prebuild --platform android   # or ios
npx expo run:android                   # or run:ios
```

`pnpm native:prepare` must run before `expo prebuild` and `pod install`: the Mesh module is
autolinked, and CocoaPods and Gradle fail without its artifacts. Android needs the SDK and NDK;
iOS needs Xcode and CocoaPods. A simulator build needs no team, but it must be signed ad hoc
(`CODE_SIGN_IDENTITY=-`, Xcode's "Sign to Run Locally"): a build with `CODE_SIGNING_ALLOWED=NO`
has no keychain entitlement, so the vault refuses to open and Noli stops at "Noli can't open its
data". Device builds read the team from `NOLI_IOS_TEAM_ID`.

With a client installed, start Metro with `npx expo start --dev-client`.

A release build (`./gradlew assembleRelease`) never falls back to the debug key, so it needs a
keystore. For one that is only checked or run on an emulator, make a throwaway key first, from the
repository root: `eval "$(.github/scripts/throwaway-keystore.sh)"`. It can't update an install
signed with the project key.

All variants declare `_noli-mesh._tcp` in `NSBonjourServices` on iOS for opt-in local-network
discovery; only the development variant (`APP_VARIANT=development`, as `pnpm ios:dev` and
`pnpm android:dev` set it) also declares the dev launcher's `_expo._tcp` Bonjour service. A Debug
build of the preview, nightly, canary, or production variant can't find Metro on the network by
itself: enter Metro's URL in its launcher.

## Side-by-side prerelease tracks (`nightly` and `canary`)

`APP_VARIANT=nightly` (`codes.noli.mobile.nightly`, scheme `noli-nightly`, display name `Noli Nightly`)
and `APP_VARIANT=canary` (`codes.noli.mobile.canary`, scheme `noli-canary`, display name `Noli Canary`)
install side-by-side with stable `Noli` (`codes.noli.mobile`), with isolated iOS App Groups,
Keychain access groups, and share extensions.

Prereleases are triggered manually via [`.github/workflows/prerelease.yml`](../../.github/workflows/prerelease.yml):

- Force-push pointer branch `nightly` (typically `git push -f origin origin/staging:nightly`) or
  `canary` (e.g. `git push -f origin HEAD:canary`), or run **Prerelease** via `workflow_dispatch`
  (which defaults to `dry_run: true`, using a throwaway Android keystore and unsigned iOS archive;
  manual dispatch requires `prerelease.yml` on `main`).
- Android builds sign inside isolated per-channel GitHub Environments (`nightly-signing` /
  `canary-signing`, never `NOLI_ANDROID_RELEASE_KEYSTORE`) and publish the signed APK plus
  `SHA256SUMS.txt` as a GitHub prerelease (`<track>-<ver>-<track>.YYYYMMDD.<N>`, keeping the newest
  10 per track and never touching `/releases/latest`).
- Store build numbers (`versionCode` / `CFBundleVersion`) come from `NOLI_STORE_BUILD_NUMBER`
  (`1_000_000_000 + runNumber * 100 + runAttempt`, strictly monotonic and disjoint from stable
  `storeBuildNumber(APP_VERSION)`). Local `nightly`/`canary` builds without `NOLI_STORE_BUILD_NUMBER`
  fall back to `storeBuildNumber(APP_VERSION)`.
- TestFlight and Google Play (`internal` / `alpha`) uploads are opt-in via repository variables:
  `NIGHTLY_TESTFLIGHT_ENABLED`, `CANARY_TESTFLIGHT_ENABLED`, `NIGHTLY_PLAY_ENABLED`,
  `CANARY_PLAY_ENABLED` (set to `true`), plus optional `NIGHTLY_PLAY_TRACK` / `CANARY_PLAY_TRACK`
  (`internal` or `alpha`, default `internal`) and `NIGHTLY_PLAY_STATUS` / `CANARY_PLAY_STATUS`
  (`completed` or `draft`, default `completed`).
- Sideloaded GitHub Release APKs are signed with the channel's upload key; if the same package is
  enrolled in Play App Signing with a separate Google-managed app signing key, switching between a
  GitHub APK and a Play install requires uninstalling first.

## Checks

From the repository root, the per-pull-request checks:

```bash
pnpm fmt:check
pnpm check:workspace   # pnpm-workspace.yaml matches noli/ plus pnpm-workspace.mobile.yaml
pnpm check:identity    # nothing still names upstream outside the credits
pnpm check:outbound    # no telemetry, account or push dependency, and no removed destination
pnpm typecheck
pnpm lint
```

Unit tests run with `npx vp test run` from this folder; the full suites run at each promotion
from `staging`.
