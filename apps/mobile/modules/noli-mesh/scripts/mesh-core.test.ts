import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import {
  APP_MINIMUM,
  CONSUMER,
  DRY_RUN_VERSION,
  LOCK_FILE,
  MESH_CORE_RELEASE_BASE,
  MOBILE_C_ABI,
  allowedLockTags,
  consumerArgs,
  expectedRegistryUrl,
  fetchPackage,
  isAllowedLockTag,
  main,
  readLock,
  resolveSource,
} from "./mesh-core.mts";

let scratch: string;
beforeEach(() => {
  scratch = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "mesh-core-test-"));
});
afterEach(() => NodeFS.rmSync(scratch, { recursive: true, force: true }));

describe("the committed lock", () => {
  it("pins one stable tagged GitHub release with both platforms", () => {
    const lock = JSON.parse(NodeFS.readFileSync(LOCK_FILE, "utf8"));
    expect(lock.version).not.toContain("-nightly.");
    expect(lock.version).not.toContain("-canary.");
    expect(lock.tag).toBe(`v${lock.version}`);
    expect(lock.registry).toBe(`${MESH_CORE_RELEASE_BASE}v${lock.version}`);
    expect(lock.source_commit).toMatch(/^[0-9a-f]{40}$/);
    expect(lock.mobile_c_abi).toBe(3);
    expect(MOBILE_C_ABI).toBe(3);
    expect(lock.platforms.ios.targets).toEqual(["ios-arm64", "ios-arm64-simulator"]);
    expect(lock.platforms.android.targets).toEqual(["android-arm64-v8a", "android-x86_64"]);
  });
});

describe("prerelease tag support (mesh-core.mts + mobile_consumer.py)", () => {
  const vendorDir = NodePath.dirname(CONSUMER);
  const checkLockPython = (lock: Record<string, unknown>) =>
    NodeChildProcess.spawnSync(
      "python3",
      [
        "-c",
        "import json, sys; sys.path.insert(0, sys.argv[1]); import mobile_consumer; mobile_consumer.check_lock(json.loads(sys.argv[2]))",
        vendorDir,
        JSON.stringify(lock),
      ],
      { encoding: "utf8" },
    );

  const validCases: ReadonlyArray<
    readonly [label: string, version: string, tag: string | null, registry: string]
  > = [
    ["stable v*", "0.2.6", "v0.2.6", `${MESH_CORE_RELEASE_BASE}v0.2.6`],
    ["semver rc v*", "0.2.7-rc.1", "v0.2.7-rc.1", `${MESH_CORE_RELEASE_BASE}v0.2.7-rc.1`],
    [
      "nightly prerelease",
      "0.2.7-nightly.20270101.4",
      "nightly-0.2.7-nightly.20270101.4",
      `${MESH_CORE_RELEASE_BASE}nightly-0.2.7-nightly.20270101.4`,
    ],
    [
      "canary prerelease",
      "0.2.7-canary.20270101.5",
      "canary-0.2.7-canary.20270101.5",
      `${MESH_CORE_RELEASE_BASE}canary-0.2.7-canary.20270101.5`,
    ],
    ["dry run", DRY_RUN_VERSION, null, `${MESH_CORE_RELEASE_BASE}v${DRY_RUN_VERSION}`],
  ];

  it.each(validCases)(
    "accepts %s in both mesh-core.mts and mobile_consumer.py",
    (_label, version, tag, registry) => {
      const base = JSON.parse(NodeFS.readFileSync(LOCK_FILE, "utf8")) as Record<string, unknown>;
      const lock = { ...base, version, tag, registry };
      const lockFile = NodePath.join(scratch, "valid-lock.json");
      NodeFS.writeFileSync(lockFile, JSON.stringify(lock));

      expect(isAllowedLockTag(version, tag)).toBe(true);
      expect(expectedRegistryUrl(version, tag)).toBe(registry);
      expect(readLock(lockFile)).toMatchObject({ version, tag, registry });
      const py = checkLockPython(lock);
      expect(py.status, py.stderr).toBe(0);
    },
  );

  const invalidCases: ReadonlyArray<
    readonly [label: string, version: string, tag: string | null, registry: string]
  > = [
    [
      "nightly tag on stable version",
      "0.2.6",
      "nightly-0.2.6",
      `${MESH_CORE_RELEASE_BASE}nightly-0.2.6`,
    ],
    [
      "canary tag on stable version",
      "0.2.6",
      "canary-0.2.6",
      `${MESH_CORE_RELEASE_BASE}canary-0.2.6`,
    ],
    [
      "cross-channel nightly/canary",
      "0.2.7-nightly.20270101.4",
      "canary-0.2.7-nightly.20270101.4",
      `${MESH_CORE_RELEASE_BASE}canary-0.2.7-nightly.20270101.4`,
    ],
    [
      "unknown channel tag",
      "0.2.7-beta.1",
      "beta-0.2.7-beta.1",
      `${MESH_CORE_RELEASE_BASE}beta-0.2.7-beta.1`,
    ],
    [
      "mismatched tag/registry",
      "0.2.7-nightly.20270101.4",
      "nightly-0.2.7-nightly.20270101.4",
      `${MESH_CORE_RELEASE_BASE}v0.2.7-nightly.20270101.4`,
    ],
    [
      "foreign registry",
      "0.2.7-canary.20270101.5",
      "canary-0.2.7-canary.20270101.5",
      "https://evil.example/releases/download/canary-0.2.7-canary.20270101.5",
    ],
    [
      "path traversal in version",
      "0.2.7-nightly.1/../../v0.2.6",
      "nightly-0.2.7-nightly.1/../../v0.2.6",
      `${MESH_CORE_RELEASE_BASE}nightly-0.2.7-nightly.1/../../v0.2.6`,
    ],
    [
      "non-null tag on dry run",
      DRY_RUN_VERSION,
      `v${DRY_RUN_VERSION}`,
      `${MESH_CORE_RELEASE_BASE}v${DRY_RUN_VERSION}`,
    ],
  ];

  it.each(invalidCases)(
    "rejects %s in both mesh-core.mts and mobile_consumer.py",
    (_label, version, tag, registry) => {
      const base = JSON.parse(NodeFS.readFileSync(LOCK_FILE, "utf8")) as Record<string, unknown>;
      const lock = { ...base, version, tag, registry };
      const lockFile = NodePath.join(scratch, "invalid-lock.json");
      NodeFS.writeFileSync(lockFile, JSON.stringify(lock));

      expect(() => readLock(lockFile)).toThrow();
      const py = checkLockPython(lock);
      expect(py.status).not.toBe(0);
    },
  );

  it("exposes allowedLockTags for stable, prerelease, and dry-run versions", () => {
    expect(allowedLockTags("0.2.6")).toEqual(["v0.2.6"]);
    expect(allowedLockTags("0.2.7-nightly.20270101.4")).toEqual([
      "v0.2.7-nightly.20270101.4",
      "nightly-0.2.7-nightly.20270101.4",
    ]);
    expect(allowedLockTags("0.2.7-canary.20270101.5")).toEqual([
      "v0.2.7-canary.20270101.5",
      "canary-0.2.7-canary.20270101.5",
    ]);
    expect(allowedLockTags(DRY_RUN_VERSION)).toEqual([null]);
  });

  it("pins and fetches a prerelease-tagged Android package end-to-end from a local mirror", () => {
    const version = "0.2.7-canary.20270101.9";
    const tag = `canary-${version}`;
    const commit = "a".repeat(40);
    const mirror = NodePath.join(scratch, "mirror");
    NodeFS.mkdirSync(mirror);

    // Build a valid minimal Android mobile package + manifest via vendored mobile.py.
    const builder = `
import io, json, struct, sys, tarfile
from pathlib import Path
sys.path.insert(0, sys.argv[1])
import mobile

mirror = Path(sys.argv[2])
version, tag, commit = sys.argv[3], sys.argv[4], sys.argv[5]

def fake_elf(machine):
    header = bytearray(64 + 56)
    header[0:4] = b"\\x7fELF"
    header[4] = 2
    header[5] = 1
    struct.pack_into("<HH", header, 16, 3, machine)
    struct.pack_into("<Q", header, 32, 64)
    struct.pack_into("<HH", header, 54, 56, 1)
    # PT_LOAD segment aligned to 16 KiB with vaddr - offset == 0 mod 16384.
    struct.pack_into("<I", header, 64, 1)
    struct.pack_into("<QQ", header, 64 + 8, 0, 0)
    struct.pack_into("<Q", header, 64 + 48, mobile.PAGE)
    return bytes(header)

libs = {"arm64-v8a": fake_elf(183), "x86_64": fake_elf(62)}
aar = mobile.build_aar(libs, 26)
header_h = b"#define NOLI_MESH_ABI_VERSION 3u\\n" + b"".join(
    f"void noli_mesh_fn_{i}(void);\\n".encode() for i in range(18)
)
files = {
    mobile.AAR: aar,
    mobile.HEADER: header_h,
    "LICENSE": b"AGPL-3.0-only\\n",
    "sbom.spdx.json": json.dumps({"spdxVersion": "SPDX-2.3"}).encode(),
    "notices/notice.txt": b"notice\\n",
}
buf = io.BytesIO()
with tarfile.open(fileobj=buf, mode="w:gz") as tar:
    for name, data in sorted(files.items()):
        info = tarfile.TarInfo(name)
        info.size = len(data)
        tar.addfile(info, io.BytesIO(data))
archive_bytes = buf.getvalue()
inventory = [mobile.record(name, data) for name, data in sorted(files.items())]
by_name = {item["filename"]: item for item in inventory}
manifest = {
    "schema_version": 1,
    "kind": "mobile",
    "target": "android",
    "version": version,
    "tag": tag,
    "source_commit": commit,
    "contracts": mobile.contracts(3),
    "archive": mobile.record("noli-mesh-android.tar.gz", archive_bytes),
    "package": {"filename": mobile.AAR, "format": "aar"},
    "header": by_name[mobile.HEADER],
    "license": by_name["LICENSE"],
    "sbom": by_name["sbom.spdx.json"],
    "notices": [by_name["notices/notice.txt"]],
    "files": inventory,
    "slices": [
        {
            "target": "android-arm64-v8a",
            "abi": "arm64-v8a",
            "load_alignment": mobile.PAGE,
            "app_contribution_bytes": len(libs["arm64-v8a"]),
            "library": {**mobile.record("jni/arm64-v8a/libnolimesh.so", libs["arm64-v8a"]), "container": mobile.AAR},
        },
        {
            "target": "android-x86_64",
            "abi": "x86_64",
            "load_alignment": mobile.PAGE,
            "app_contribution_bytes": len(libs["x86_64"]),
            "library": {**mobile.record("jni/x86_64/libnolimesh.so", libs["x86_64"]), "container": mobile.AAR},
        },
    ],
    "toolchain": {key: "test" for key in mobile.TOOLCHAIN["android"]},
    "minimum": 26,
    "tailscale": {"module": "tailscale.com", "version": "v1.0.0", "pin_test": {"name": mobile.PIN_TEST, "result": "pass"}},
    "gates": {gate: "pass" for gate in mobile.GATES["android"]},
    "build": {"host": "test"},
    "signing": "unsigned",
    "link": {
        "single_go_runtime": True,
        "statement": mobile.SINGLE_GO_RUNTIME,
        "ios_frameworks": mobile.IOS_FRAMEWORKS,
        "ios_libraries": mobile.IOS_LIBRARIES,
    },
}
(mirror / "manifest-android.json").write_bytes(mobile.json_bytes(manifest))
(mirror / "noli-mesh-android.tar.gz").write_bytes(archive_bytes)
`;
    const built = NodeChildProcess.spawnSync(
      "python3",
      ["-c", builder, vendorDir, mirror, version, tag, commit],
      { encoding: "utf8" },
    );
    expect(built.status, built.stderr).toBe(0);

    // Pin using --tag canary-...
    const pinned = NodeChildProcess.spawnSync(
      "python3",
      [
        CONSUMER,
        "pin",
        version,
        commit,
        "3",
        "--tag",
        tag,
        "--platform",
        "android",
        "--from",
        mirror,
      ],
      { encoding: "utf8" },
    );
    expect(pinned.status, pinned.stderr).toBe(0);
    const lockFile = NodePath.join(scratch, "canary.lock.json");
    NodeFS.writeFileSync(lockFile, pinned.stdout);
    expect(readLock(lockFile)).toMatchObject({
      version,
      tag,
      registry: `${MESH_CORE_RELEASE_BASE}${tag}`,
    });

    // Fetch via mesh-core.mts into a fresh dest.
    const dest = NodePath.join(scratch, "vendor", "android");
    const report = fetchPackage({
      platform: "android",
      source: { kind: "mirror", dir: mirror },
      cache: NodePath.join(scratch, "cache"),
      lockFile,
      dest,
    });
    expect(report).toContain(`Verified and extracted android ${version}`);
    expect(NodeFS.existsSync(NodePath.join(dest, "noli-mesh.aar"))).toBe(true);

    // Dry-run refuses --tag.
    const badDryPin = NodeChildProcess.spawnSync(
      "python3",
      [
        CONSUMER,
        "pin",
        DRY_RUN_VERSION,
        commit,
        "3",
        "--tag",
        `v${DRY_RUN_VERSION}`,
        "--platform",
        "android",
        "--from",
        mirror,
      ],
      { encoding: "utf8" },
    );
    expect(badDryPin.status).not.toBe(0);
    expect(badDryPin.stderr).toContain("--tag is not allowed");
  });
});

describe("a lock for another mobile C ABI", () => {
  it("is refused before anything is fetched", () => {
    const lockFile = NodePath.join(scratch, "lock.json");
    const lock = JSON.parse(NodeFS.readFileSync(LOCK_FILE, "utf8"));
    NodeFS.writeFileSync(lockFile, JSON.stringify({ ...lock, mobile_c_abi: 1 }));
    expect(() => readLock(lockFile)).toThrow(/mobile_c_abi 1; this module needs 3/);
    const python = NodePath.join(scratch, "never.sh");
    NodeFS.writeFileSync(python, "#!/bin/sh\nexit 0\n");
    NodeFS.chmodSync(python, 0o755);
    const dest = NodePath.join(scratch, "vendor", "ios");
    expect(() =>
      fetchPackage({
        platform: "ios",
        source: { kind: "registry" },
        cache: NodePath.join(scratch, "cache"),
        dest,
        lockFile,
        python,
      }),
    ).toThrow(/this module needs 3/);
    expect(NodeFS.existsSync(dest)).toBe(false);
  });
});

describe("the command line", () => {
  it("refuses --from or --cache without a directory", () => {
    const errors: string[] = [];
    const original = console.error;
    console.error = (message: string) => void errors.push(message);
    try {
      expect(main(["fetch", "ios", "--from"])).toBe(2);
      expect(main(["fetch", "ios", "--cache"])).toBe(2);
      expect(main(["fetch", "--from", "--offline", "ios"])).toBe(2);
      expect(main(["fetch", "--cache", "", "ios"])).toBe(2);
    } finally {
      console.error = original;
    }
    expect(errors).toHaveLength(4);
    expect(errors[0]).toMatch(/^--from needs a directory/);
    expect(errors[1]).toMatch(/^--cache needs a directory/);
  });
});

describe("resolveSource", () => {
  it("prefers files on disk, then the cache, then the public release", () => {
    expect(resolveSource("/m", true)).toEqual({ kind: "mirror", dir: "/m" });
    expect(resolveSource(undefined, true)).toEqual({ kind: "cache" });
    expect(resolveSource(undefined, false)).toEqual({ kind: "registry" });
  });
});

describe("consumerArgs", () => {
  it("passes the app's own floors so the consumer refuses a package built for a newer OS", () => {
    expect(APP_MINIMUM.ios).toBe("18.0");
    expect(APP_MINIMUM.android).toBe("26");
    const args = consumerArgs({
      lockFile: "/l.json",
      platform: "android",
      dest: "/d",
      cache: "/c",
      offline: true,
    });
    expect(args.slice(1)).toEqual([
      "fetch",
      "/l.json",
      "android",
      "/d",
      "--cache",
      "/c",
      "--app-minimum",
      "26",
      "--offline",
    ]);
  });
});

describe("fetchPackage", () => {
  it("installs nothing when the files differ from the lock (reference consumer)", async () => {
    const lock = readLock();
    const mirror = NodePath.join(scratch, "mirror");
    const dest = NodePath.join(scratch, "vendor", "ios");
    NodeFS.mkdirSync(mirror);
    // The pinned sizes with the wrong bytes.
    NodeFS.writeFileSync(
      NodePath.join(mirror, lock.platforms.ios.manifest.filename),
      Buffer.alloc(lock.platforms.ios.manifest.size, 0x20),
    );
    NodeFS.writeFileSync(
      NodePath.join(mirror, lock.platforms.ios.archive.filename),
      Buffer.alloc(lock.platforms.ios.archive.size),
    );
    expect(() =>
      fetchPackage({
        platform: "ios",
        source: { kind: "mirror", dir: mirror },
        cache: NodePath.join(scratch, "cache"),
        dest,
      }),
    ).toThrow(/mobile_consumer/);
    expect(NodeFS.existsSync(dest)).toBe(false);
  });

  it("lets the consumer download the pinned release itself", () => {
    const python = NodePath.join(scratch, "argv.sh");
    NodeFS.writeFileSync(python, '#!/bin/sh\nprintf "%s\\n" "$@"\n');
    NodeFS.chmodSync(python, 0o755);
    const report = fetchPackage({
      platform: "ios",
      source: { kind: "registry" },
      cache: NodePath.join(scratch, "cache"),
      dest: NodePath.join(scratch, "vendor", "ios"),
      python,
    });
    const lines = report.split("\n");
    expect(lines.slice(0, 2)).toEqual([CONSUMER, "fetch"]);
    expect(lines).not.toContain("--from");
    expect(lines).not.toContain("--offline");
  });
});
