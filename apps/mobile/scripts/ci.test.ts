import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { expect, it } from "vite-plus/test";

import { MAESTRO_VERSION } from "../e2e/maestro/passes.mts";

const APP = NodePath.resolve(import.meta.dirname, "..");
const CI = NodePath.resolve(APP, "../../.github/workflows/ci.yml");

/** A module's Gradle project, as Expo's autolinking names it from its package name. */
function gradleProject(module: string): string {
  const manifest = NodePath.join(APP, "modules", module, "package.json");
  if (!NodeFS.existsSync(manifest)) return module;
  const { name } = JSON.parse(NodeFS.readFileSync(manifest, "utf8")) as { name: string };
  return name.replace(/^@/, "").replace(/\W+/g, "-");
}

/** The promotion's manual gate whose label starts with `label`. */
function manualGate(label: string): string {
  const line = NodeFS.readFileSync(CI, "utf8")
    .split("\n")
    .find((candidate) => candidate.includes(`- [ ] **${label}`));
  expect(line).toBeDefined();
  return line!;
}

/** The development build's native test step, up to the next step, with its comments dropped. */
function nativeTestStep(): string {
  const workflow = NodeFS.readFileSync(CI, "utf8");
  const start = workflow.indexOf("- name: Native module unit tests");
  expect(start).toBeGreaterThan(-1);
  const end = workflow.indexOf("- name:", start + 1);
  return workflow
    .slice(start, end === -1 ? undefined : end)
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("\n");
}

it("runs every native module's JVM tests in CI", () => {
  const modules = NodeFS.readdirSync(NodePath.join(APP, "modules"));
  const step = nativeTestStep();
  expect(step).toContain("if: matrix.variant == 'development'");

  const withTests = modules.filter((module) =>
    NodeFS.existsSync(NodePath.join(APP, "modules", module, "android/src/test")),
  );
  const tasks = [...step.matchAll(/:([\w-]+):testDebugUnitTest/g)].map((match) => match[1]);
  expect(withTests.length).toBeGreaterThan(0);
  expect(tasks.toSorted()).toEqual(withTests.map(gradleProject).toSorted());

  // A module's own JVM test project, outside the app's Gradle build.
  for (const module of modules.filter((name) =>
    NodeFS.existsSync(NodePath.join(APP, "modules", name, "tests/run-android.sh")),
  )) {
    expect(step).toContain(`../modules/${module}/tests/run-android.sh`);
  }
});

it("lists every native test suite nothing runs as a manual gate", () => {
  const modules = NodeFS.readdirSync(NodePath.join(APP, "modules"));
  const exists = (module: string, path: string) =>
    NodeFS.existsSync(NodePath.join(APP, "modules", module, path));

  const instrumented = manualGate("Android instrumented module tests");
  const projects = [...instrumented.matchAll(/:([\w-]+):connectedDebugAndroidTest/g)].map(
    (match) => match[1],
  );
  expect(projects.toSorted()).toEqual(
    modules
      .filter((module) => exists(module, "android/src/androidTest"))
      .map(gradleProject)
      .toSorted(),
  );

  const ios = manualGate("Native module tests on iOS");
  for (const module of modules) {
    for (const script of ["scripts/ios-tests.sh", "tests/run-ios.sh"]) {
      if (exists(module, script)) expect(ios).toContain(`modules/${module}/${script}`);
    }
    for (const podspec of NodeFS.readdirSync(NodePath.join(APP, "modules", module))) {
      if (!podspec.endsWith(".podspec")) continue;
      const spec = NodeFS.readFileSync(NodePath.join(APP, "modules", module, podspec), "utf8");
      if (spec.includes("test_spec")) expect(ios).toContain(podspec.replace(/\.podspec$/, ""));
    }
  }
  // Config plugins' own hosted tests, such as the share extension's.
  for (const plugin of NodeFS.readdirSync(NodePath.join(APP, "plugins"))) {
    if (NodeFS.existsSync(NodePath.join(APP, "plugins", plugin, "ios-tests.sh"))) {
      expect(ios).toContain(`plugins/${plugin}/ios-tests.sh`);
    }
  }
});

it("blocks Gradle's plugin portal before the Android build first runs Gradle", () => {
  const workflow = NodeFS.readFileSync(CI, "utf8");
  const block = workflow.indexOf("- name: Block Gradle's plugin portal");
  expect(block).toBeGreaterThan(-1);
  expect(block).toBeLessThan(workflow.indexOf("./gradlew"));
  const step = workflow.slice(block, workflow.indexOf("- name:", block + 1));
  expect(step).toContain("0.0.0.0 plugins.gradle.org plugins-artifacts.gradle.org");
  expect(step).toContain(":: plugins.gradle.org plugins-artifacts.gradle.org");
  // And it checks the portal no longer answers.
  expect(step).toContain("https://plugins.gradle.org/m2/");
});

/** The Android build job, with its comments dropped. */
function androidJob(): string {
  const workflow = NodeFS.readFileSync(CI, "utf8");
  const start = workflow.indexOf("\n  build-android:");
  expect(start).toBeGreaterThan(-1);
  const end = workflow.slice(start + 1).search(/\n {2}[\w-]+:\n/);
  return workflow
    .slice(start, end === -1 ? undefined : start + 1 + end)
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("\n");
}

/** The step of `job` that starts with `head`, up to the next step. */
function step(job: string, head: string): string {
  const start = job.indexOf(head);
  expect(start).toBeGreaterThan(-1);
  const end = job.indexOf("\n      - ", start);
  return job.slice(start, end === -1 ? undefined : end);
}

it("keeps Gradle's downloads between Android builds, saved only by a whole passing main run", () => {
  const job = androidJob();
  const restore = step(job, "- name: Restore Gradle's downloads");
  const save = step(job, "- name: Save Gradle's downloads");
  const prebuild = job.indexOf("- name: Prebuild");
  const upload = job.indexOf("actions/upload-artifact@");
  expect(prebuild).toBeGreaterThan(-1);
  expect(upload).toBeGreaterThan(-1);
  // Plain actions/cache: setup-gradle's default cache is closed source and reports to Gradle.
  expect(restore).toContain("uses: actions/cache/restore@");
  // The save takes this step's key.
  expect(restore).toMatch(/^ +id: gradle-cache$/m);
  expect(save).toContain("uses: actions/cache/save@");
  expect(NodeFS.readFileSync(CI, "utf8")).not.toContain("gradle/actions/setup-gradle");
  // Its key hashes the app's Gradle files, so after Prebuild writes them, and before Gradle runs;
  // every Gradle project the job builds, and the lockfile behind node_modules' own.
  expect(job.indexOf(restore)).toBeGreaterThan(prebuild);
  expect(job.indexOf(restore)).toBeLessThan(job.indexOf("./gradlew"));
  expect(restore).toContain(
    "key: gradle-v1-${{ runner.os }}-${{ matrix.variant }}-${{ hashFiles('pnpm-lock.yaml', 'apps/mobile/package.json', " +
      "'apps/mobile/android/**/*.gradle*', 'apps/mobile/android/gradle.properties', " +
      "'apps/mobile/android/gradle/wrapper/gradle-wrapper.properties', " +
      "'apps/mobile/modules/*/android/**/*.gradle*', 'apps/mobile/modules/*/tests/android/**/*.gradle*', " +
      "'apps/mobile/modules/*/nitrogen/generated/android/*.gradle*') }}",
  );
  // A changed key falls back to the variant's newest entry: a promotion's dependency bump fetches
  // only what changed. Safe, since only a whole passing run saves.
  expect(restore).toMatch(
    /^ +restore-keys: gradle-v1-\$\{\{ runner\.os \}\}-\$\{\{ matrix\.variant \}\}-$/m,
  );
  // The downloads, the same paths both ways (they are part of the cache's version).
  const paths = (text: string) => text.slice(text.indexOf("path: |"), text.indexOf("key:"));
  expect(
    paths(restore)
      .split("\n")
      .map((line) => line.trim()),
  ).toEqual(["path: |", "~/.gradle/caches/modules-2", "~/.gradle/wrapper/dists", ""]);
  expect(paths(save)).toBe(paths(restore));
  // Last, and only from a passing main run that missed: no thin entry from a failed download,
  // no entries from other branches, PRs or tags crowding main's out of the quota.
  const saved =
    /^ +if: success\(\) && steps\.gradle-cache\.outputs\.cache-hit != 'true' && github\.ref == 'refs\/heads\/main'$/m;
  expect(job.indexOf(save)).toBeGreaterThan(job.lastIndexOf("./gradlew"));
  expect(job.indexOf(save)).toBeGreaterThan(upload);
  expect(job.indexOf("\n      - ", job.indexOf(save) + 1)).toBe(-1);
  expect(save).toMatch(saved);
  expect(save).toContain("key: ${{ steps.gradle-cache.outputs.cache-primary-key }}");
  expect(save).not.toContain("if-no-files-found");
  // Gradle's lock files deleted just before, under the same condition: actions/cache's exclusions
  // do not reach into a directory it caches whole.
  const locks = step(job, "- name: Drop Gradle's lock files");
  expect(job.indexOf(locks)).toBeLessThan(job.indexOf(save));
  const afterLocks = job.indexOf("\n      - ", job.indexOf(locks) + 1);
  expect(job.slice(afterLocks).trimStart().startsWith("- name: Save Gradle's downloads")).toBe(
    true,
  );
  expect(locks).toMatch(saved);
  expect(locks).toContain(
    'rm -f "$HOME"/.gradle/caches/modules-2/*.lock "$HOME/.gradle/caches/modules-2/gc.properties"',
  );
  expect(locks).toContain("-name '*.lck' -delete");
  // And says what each run added to the cache, measured from a mark set right after the restore;
  // a report only, which never fails the job and so never stops the save.
  const mark = step(job, "- name: Mark Gradle's restored downloads");
  expect(job.indexOf(mark)).toBeGreaterThan(job.indexOf(restore));
  expect(job.indexOf(mark)).toBeLessThan(job.indexOf("./gradlew"));
  expect(mark).toMatch(/^ +run: touch "\$RUNNER_TEMP\/gradle-restored"$/m);
  const report = step(job, "- name: Gradle's downloads this run");
  expect(report).toMatch(/^ +if: always\(\)$/m);
  expect(report).toMatch(/^ +continue-on-error: true$/m);
  expect(report).toContain('-newer "$RUNNER_TEMP/gradle-restored"');
  expect(report).toContain('dirs=("$home/files-2.1")');
  expect(report).toContain("not measured");
  expect(report).toContain('tee -a "$GITHUB_STEP_SUMMARY"');
  expect(job.indexOf(report)).toBeGreaterThan(job.lastIndexOf("./gradlew"));
  // The upload still fails on missing builds.
  expect(step(job, "- uses: actions/upload-artifact@")).toContain("if-no-files-found: error");
  // One cache only: setup-java's would race it for the same files.
  expect(job).not.toContain("cache: gradle");
});

it("runs the Maestro flows on the development build, with the Maestro they are written for", () => {
  const workflow = NodeFS.readFileSync(CI, "utf8");
  const start = workflow.indexOf("  maestro-android:");
  expect(start).toBeGreaterThan(-1);
  const job = workflow.slice(start, workflow.indexOf("\n  # ", start + 1));
  expect(job).toContain("needs: build-android");
  expect(job).toContain(`MAESTRO_VERSION: "${MAESTRO_VERSION}"`);
  expect(job).toMatch(/MAESTRO_SHA256: [0-9a-f]{64}/);
  expect(job).toContain("name: android-development");
  expect(job).toContain("node apps/mobile/e2e/maestro/android.mts");
  expect(manualGate("Maestro flows on the iOS Simulator")).toContain(
    "node apps/mobile/e2e/maestro/ios.mts",
  );
});

it("draws the iOS diff harness's chrome faces from the files the app bundles", () => {
  const bundled = [
    ...NodeFS.readFileSync(NodePath.join(APP, "app.config.ts"), "utf8").matchAll(
      /"@expo-google-fonts\/jetbrains-mono\/([^"]+\.ttf)"/g,
    ),
  ].map((match) => match[1]!);
  const harness = [
    ...NodeFS.readFileSync(
      NodePath.join(APP, "modules/noli-review-diff/tests/run-ios.sh"),
      "utf8",
    ).matchAll(/\$fonts\/([^:"]+\.ttf)/g),
  ].map((match) => match[1]!);
  expect(bundled.length).toBeGreaterThan(0);
  expect(harness.toSorted()).toEqual(bundled.toSorted());
  for (const file of bundled) {
    expect(
      NodeFS.existsSync(NodePath.join(APP, "node_modules/@expo-google-fonts/jetbrains-mono", file)),
      file,
    ).toBe(true);
  }
});

it("lets reusable static-only CI skip promotion jobs and disable pnpm cache saving", () => {
  const workflow = NodeFS.readFileSync(CI, "utf8");
  expect(workflow).toContain("static_only:");
  expect(workflow).toContain("inputs.static_only == true && github.run_id");
  // Exact non-falsy expression order (reversing to `== true && '' || 'pnpm'` always evaluates to 'pnpm').
  expect(workflow).toContain("cache: ${{ inputs.static_only != true && 'pnpm' || '' }}");
  expect(workflow).toContain("package-manager-cache: false");
  for (const jobName of [
    "build-android",
    "maestro-android",
    "prebuild-reproducible",
    "vitest",
    "build-ios-simulator",
    "manual-gates",
  ]) {
    const start = workflow.indexOf(`\n  ${jobName}:`);
    expect(start, jobName).toBeGreaterThan(-1);
    const end = workflow.slice(start + 1).search(/\n {2}[\w-]+:\n/);
    const block = workflow.slice(start, end === -1 ? undefined : start + 1 + end);
    expect(block, jobName).toContain("inputs.static_only != true &&");
  }
});

it("enforces security, isolation, and store invariants across prerelease.yml and its actions", () => {
  const repoRoot = NodePath.resolve(APP, "../..");
  const prereleasePath = NodePath.join(repoRoot, ".github/workflows/prerelease.yml");
  const androidActionPath = NodePath.join(
    repoRoot,
    ".github/actions/build-android-prerelease/action.yml",
  );
  const iosActionPath = NodePath.join(repoRoot, ".github/actions/build-ios-prerelease/action.yml");
  const publishScriptPath = NodePath.join(repoRoot, ".github/scripts/publish-prerelease.sh");
  const signerScriptPath = NodePath.join(repoRoot, ".github/scripts/verify-release-signer.sh");

  const prerelease = NodeFS.readFileSync(prereleasePath, "utf8");
  const androidAction = NodeFS.readFileSync(androidActionPath, "utf8");
  const iosAction = NodeFS.readFileSync(iosActionPath, "utf8");
  const publishScript = NodeFS.readFileSync(publishScriptPath, "utf8");
  const signerScript = NodeFS.readFileSync(signerScriptPath, "utf8");

  // Triggers: pointer branches nightly & canary + manual dispatch defaulting to dry_run: true.
  // Never auto-builds on staging/main pushes and never runs on a schedule/cron.
  expect(prerelease).toContain("branches: [nightly, canary]");
  expect(prerelease).toContain("default: true");
  expect(prerelease).not.toMatch(/^\s+schedule:/m);
  expect(prerelease).not.toMatch(/^\s+cron:/m);
  expect(prerelease).not.toMatch(/branches:\s*\[[^\]]*(?:staging|main)/);

  // Never touches the production Android release keystore (strip comments first).
  const stripComments = (text: string) =>
    text
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("#"))
      .join("\n");
  expect(stripComments(prerelease)).not.toContain("NOLI_ANDROID_RELEASE_KEYSTORE");
  expect(stripComments(androidAction)).not.toContain("NOLI_ANDROID_RELEASE_KEYSTORE");

  // Isolated per-channel environments and pinned certificate digests.
  expect(prerelease).toContain("environment: nightly-signing");
  expect(prerelease).toContain("environment: canary-signing");
  expect(signerScript).toContain(
    "NIGHTLY=6e1caada4cd85fd32eb1a8b754e0b970722c0d5ad943295f4a6b99be049076b9",
  );
  expect(signerScript).toContain(
    "CANARY=77533236ee080ff4f9918f8aed0f2397122be14bbc2265ea2dd547b180652e5c",
  );
  expect(signerScript).toContain("cannot combine --channel with EXPECTED_SIGNER_SHA256");

  // Every external action in prerelease.yml and its composite actions is pinned to a 40-hex SHA.
  for (const [label, content] of [
    ["prerelease.yml", prerelease],
    ["build-android-prerelease", androidAction],
    ["build-ios-prerelease", iosAction],
  ] as const) {
    for (const match of content.matchAll(/^\s*-?\s*uses:\s*([^\s#]+)/gm)) {
      const target = match[1]!;
      if (target.startsWith("./")) continue;
      expect(target, `${label}: ${target}`).toMatch(/^[^@]+@[0-9a-f]{40}$/);
    }
  }

  // Every secrets.* expression in prerelease.yml is guarded inline by run_attempt == '1' and the
  // matching pointer-branch condition (no bare secrets.* references).
  const secretLines = prerelease
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#") && line.includes("secrets."));
  expect(secretLines.length).toBeGreaterThan(0);
  for (const line of secretLines) {
    expect(line).toContain("github.run_attempt == '1'");
    expect(line).toContain("github.event.deleted == false");
    expect(line).toContain("inputs.dry_run == false");
  }

  // Static checks run with static_only: true ahead of build/distribution jobs.
  expect(prerelease).toContain("uses: ./.github/workflows/ci.yml");
  expect(prerelease).toContain("static_only: true");

  // Job-level permissions & conditions: no always()/!cancelled() on job-level if:, contents: write
  // only on publish-*, id-token: write only on play-*, and store uploads ordered after publish-*.
  const jobsSection = prerelease.slice(prerelease.indexOf("\njobs:\n") + "\njobs:\n".length);
  const jobBlocks = [
    ...jobsSection.matchAll(/^ {2}([\w-]+):\n([\s\S]*?)(?=^ {2}[\w-]+:\n|(?![\s\S]))/gm),
  ];
  const jobs = new Map(jobBlocks.map((match) => [match[1]!, match[2]!]));
  expect([...jobs.keys()]).toEqual(
    expect.arrayContaining([
      "version",
      "checks",
      "build-android-nightly",
      "build-android-canary",
      "build-android-dry-run",
      "publish-nightly",
      "publish-canary",
      "testflight-nightly",
      "testflight-canary",
      "testflight-dry-run",
      "play-nightly",
      "play-canary",
      "play-dry-run",
    ]),
  );

  for (const [name, body] of jobs) {
    const jobIf = /^    if:[\s\S]*?(?=^    [a-z])/m.exec(body)?.[0] ?? "";
    expect(jobIf, `${name} job if`).not.toContain("always()");
    expect(jobIf, `${name} job if`).not.toContain("cancelled()");
    if (body.includes("contents: write")) {
      expect(["publish-nightly", "publish-canary"], name).toContain(name);
    }
    if (body.includes("id-token: write")) {
      expect(["play-nightly", "play-canary"], name).toContain(name);
    }
    if (name.endsWith("-dry-run")) {
      expect(body, name).not.toContain("environment:");
      expect(body, name).not.toContain("secrets.");
    }
  }
  expect(jobs.get("play-nightly")).toContain(
    "needs: [version, build-android-nightly, publish-nightly]",
  );
  expect(jobs.get("play-canary")).toContain(
    "needs: [version, build-android-canary, publish-canary]",
  );
  expect(jobs.get("testflight-nightly")).toContain("needs: [version, checks, publish-nightly]");
  expect(jobs.get("testflight-canary")).toContain("needs: [version, checks, publish-canary]");

  // Owner-only MACOS_RUNNER guard on every iOS job.
  for (const iosJob of ["testflight-nightly", "testflight-canary", "testflight-dry-run"]) {
    const body = jobs.get(iosJob)!;
    expect(body, iosJob).toContain("github.actor == 'MelonSmasher'");
    expect(body, iosJob).toContain("github.triggering_actor == 'MelonSmasher'");
    expect(body, iosJob).toContain("vars.MACOS_RUNNER");
  }

  // Restore-only caches and artifact integrity checks in composite actions.
  expect(androidAction).toContain("actions/cache/restore@");
  expect(androidAction).toContain("restore-keys: gradle-v1-${{ runner.os }}-production-");
  expect(androidAction).not.toContain("actions/cache/save@");
  expect(androidAction).not.toContain("gradle/actions/setup-gradle");
  expect(androidAction).toContain("package-manager-cache: false");
  expect(androidAction).toContain("plugins.gradle.org");
  expect(androidAction).toContain("verify-release-signer.sh --channel");
  expect(androidAction).toContain("go-runtimes.mts");
  expect(androidAction).toContain("check-16k.mts");
  expect(androidAction).toContain("check-native-dependencies.mts android");

  expect(iosAction).toContain("actions/cache/restore@");
  expect(iosAction).not.toContain("actions/cache/save@");
  expect(iosAction).toContain("package-manager-cache: false");
  expect(iosAction).toContain("check-native-dependencies.mts ios");
  expect(iosAction).toContain("DerivedData/SourcePackages");
  expect(iosAction).toContain("CFBundleVersion");
  expect(iosAction).toContain("CFBundleShortVersionString");
  expect(iosAction).toContain("go-runtimes.mts");

  // GitHub prerelease publishing never touches /releases/latest and safely prunes per track.
  expect(publishScript).toContain("--prerelease --latest=false");
  expect(publishScript).toContain("SHA256SUMS.txt");
  expect(publishScript).toContain("sort_by(.published_at // .created_at)");
  expect(publishScript).toContain(".tag_name != $current");
  expect(publishScript).toContain(".draft == false");
  expect(publishScript).toContain("--cleanup-tag --yes");
});
