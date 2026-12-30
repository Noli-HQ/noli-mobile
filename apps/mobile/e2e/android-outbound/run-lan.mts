// oxlint-disable effecttsgo/node-builtin-import -- A device capture script run at promotion.
/**
 * Android Wi-Fi / bridge outbound audit runner for non-Tailscale scenarios (`launch-disabled`,
 * `lan-only`, `headscale`, `suspend-disable`); keeps `run.mts` untouched for `tailscale`.
 */
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeReadlinePromises from "node:readline/promises";
import * as NodeUtil from "node:util";

import {
  type AllowedLanPeer,
  type HeadscaleFixture,
  type LanFixture,
  type OutboundScenario,
  scenarioAllowlist,
} from "../../../../scripts/lib/outbound-allowlist.ts";
import { analyze } from "./analyze.mts";
import {
  APP_DSCP,
  BROWSER_DSCP,
  CONTROL_DSCP,
  CONTROL_IPV4,
  CONTROL_IPV6,
  END_PHASE,
  formatReport,
  MARKER_PREFIX,
  MARKER_SUFFIX,
  type Network,
  type Verdict,
} from "./outbound.mts";

export type AndroidLanScenario = Exclude<OutboundScenario, "tailscale">;

/** Android `shell` UID used for control pings so mangle rules mark both IPv4 and IPv6 traffic. */
export const SHELL_UID = 2000;
const EGRESS_CHAIN = "NOLI_LAN_EGRESS";
const FLOWS_DIR = NodePath.join(import.meta.dirname, "flows");

/** Returns the IPv4 TOS byte matching `CONTROL_DSCP` (DSCP occupies the upper 6 bits). */
export function controlPingTos(): number {
  return CONTROL_DSCP << 2;
}

export interface AndroidLanCaptureArgs {
  readonly interfaceName?: string;
  readonly outputPath: string;
}

export interface AndroidLanNetworkConfig {
  readonly deviceIps: ReadonlyArray<string>;
  readonly gateway: string;
  readonly resolvers: ReadonlyArray<string>;
  readonly router?: ReadonlyArray<string>;
  readonly ipv6?: boolean;
}

export interface AndroidLanRunConfig {
  readonly scenario: AndroidLanScenario;
  readonly serial: string;
  readonly packageName: string;
  readonly browserPackage: string;
  readonly interfaceName: string;
  readonly outDir: string;
  readonly interactive: boolean;
  readonly network: AndroidLanNetworkConfig;
  readonly lan?: LanFixture;
  readonly headscale?: HeadscaleFixture;
}

export interface AndroidMangleRuleSet {
  readonly install: ReadonlyArray<string>;
  readonly teardown: ReadonlyArray<string>;
}

/** tcpdump argv for Android Wi-Fi/bridge capture retaining app traffic, DNS, and UDP/5353 mDNS. */
export function buildAndroidLanTcpdumpArgs(args: AndroidLanCaptureArgs): ReadonlyArray<string> {
  const iface = args.interfaceName ?? "wlan0";
  return [
    "-i",
    iface,
    "-s",
    "0",
    "-U",
    "-w",
    args.outputPath,
    "(ip or ip6) and (tcp or udp or icmp or icmp6)",
  ];
}

function shellQuote(arg: string): string {
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}

/**
 * Builds a properly shell-quoted `tcpdump` launch script for `adb shell su 0 sh -c ...`
 * that writes its own PID to `pidFile` so teardown kills only this runner's capture.
 */
export function buildAndroidTcpdumpShellCommand(args: {
  readonly interfaceName?: string;
  readonly outputPath: string;
  readonly pidFile: string;
}): string {
  const argv = buildAndroidLanTcpdumpArgs(args).map(shellQuote).join(" ");
  return `tcpdump ${argv} >/dev/null 2>&1 & echo $! > ${shellQuote(args.pidFile)}; wait $!`;
}

/**
 * Builds the complete `adb` argv for launching `tcpdump` on Android, quoting the entire
 * `sh -c` script into a single `adb shell` string so argument boundaries survive remote sh parsing.
 */
export function buildAndroidAdbCaptureArgv(args: {
  readonly serial: string;
  readonly interfaceName?: string;
  readonly outputPath: string;
  readonly pidFile: string;
}): ReadonlyArray<string> {
  const inner = buildAndroidTcpdumpShellCommand(args);
  return ["-s", args.serial, "shell", `su 0 sh -c ${shellQuote(inner)}`];
}

/**
 * Builds per-UID iptables/ip6tables mangle DSCP marking rules (`APP_DSCP`, `BROWSER_DSCP`,
 * `CONTROL_DSCP`) plus an egress guard chain allowing only `lo` and `interfaceName`.
 */
export function buildAndroidMangleRules(args: {
  readonly appUid: number;
  readonly browserUid: number | null;
  readonly interfaceName: string;
  readonly chainName?: string;
}): AndroidMangleRuleSet {
  const chain = args.chainName ?? EGRESS_CHAIN;
  const uidMarks: Array<readonly [number, number]> = [[args.appUid, APP_DSCP]];
  if (args.browserUid !== null) {
    uidMarks.push([args.browserUid, BROWSER_DSCP]);
  }
  uidMarks.push([SHELL_UID, CONTROL_DSCP]);

  const install: string[] = [];
  const teardown: string[] = [];
  for (const tables of ["iptables", "ip6tables"]) {
    for (const [uid, dscp] of uidMarks) {
      install.push(
        `${tables} -w -t mangle -I OUTPUT -m owner --uid-owner ${uid} -j DSCP --set-dscp ${dscp}`,
      );
      teardown.push(
        `${tables} -w -t mangle -D OUTPUT -m owner --uid-owner ${uid} -j DSCP --set-dscp ${dscp} || true`,
      );
    }
    install.push(`${tables} -w -N ${chain}`);
    install.push(`${tables} -w -A ${chain} -o lo -j RETURN`);
    install.push(`${tables} -w -A ${chain} -o ${args.interfaceName} -j RETURN`);
    install.push(`${tables} -w -A ${chain} -j REJECT`);
    install.push(`${tables} -w -I OUTPUT -m owner --uid-owner ${args.appUid} -j ${chain}`);

    teardown.push(`${tables} -w -D OUTPUT -m owner --uid-owner ${args.appUid} -j ${chain} || true`);
    teardown.push(`${tables} -w -F ${chain} || true`);
    teardown.push(`${tables} -w -X ${chain} || true`);
  }
  return { install, teardown };
}

/** Builds the Android Wi-Fi/physical-device network description (never hardcoding 10.0.2.15). */
export function buildAndroidLanNetwork(config: AndroidLanNetworkConfig): Network {
  if (config.deviceIps.length === 0) {
    throw new Error("Android LAN audit requires at least one device IP (--device-ip)");
  }
  return {
    guests: [...config.deviceIps],
    guestPrefix6: null,
    resolvers: [...config.resolvers],
    gateway: config.gateway,
    router: [...(config.router ?? [config.gateway])],
    trustsLookups: true,
    reviewsLookups: true,
    families: config.ipv6 ? ["IPv4", "IPv6"] : ["IPv4"],
  };
}

/** Parses `host:port` or `ip:port` fixture arguments. */
export function parseHostPort(
  raw: string,
  label: string,
): { readonly host: string; readonly port: number } {
  const idx = raw.lastIndexOf(":");
  if (idx <= 0 || idx === raw.length - 1) {
    throw new Error(`${label} must be <host>:<port>, got "${raw}"`);
  }
  const host = raw.slice(0, idx).replace(/^\[|\]$/g, "");
  const port = Number(raw.slice(idx + 1));
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new RangeError(`${label} port must be 1..65535, got "${raw}"`);
  }
  return { host, port };
}

/** Parses CLI arguments for the Android non-Tailscale outbound audit runner. */
export function parseAndroidScenarioArgs(argv: ReadonlyArray<string>): AndroidLanRunConfig {
  const { values } = NodeUtil.parseArgs({
    args: [...argv],
    options: {
      scenario: { type: "string" },
      serial: { type: "string" },
      package: { type: "string", default: "codes.noli.mobile" },
      browser: { type: "string", default: "com.android.chrome" },
      interface: { type: "string", default: "wlan0" },
      "device-ip": { type: "string", multiple: true },
      gateway: { type: "string" },
      resolver: { type: "string", multiple: true },
      peer: { type: "string", multiple: true },
      "control-host": { type: "string" },
      "control-port": { type: "string" },
      derp: { type: "string", multiple: true },
      "stun-port": { type: "string", multiple: true },
      "browser-host": { type: "string" },
      ipv6: { type: "boolean", default: false },
      interactive: { type: "boolean", default: false },
      out: { type: "string" },
    },
  });
  const scenario = values.scenario as AndroidLanScenario | undefined;
  if (
    scenario !== "launch-disabled" &&
    scenario !== "lan-only" &&
    scenario !== "headscale" &&
    scenario !== "suspend-disable"
  ) {
    throw new Error(
      "Required --scenario must be one of: launch-disabled, lan-only, headscale, suspend-disable",
    );
  }
  if (!values.serial) throw new Error("Required --serial <adb-serial> is missing");
  const deviceIps = values["device-ip"] ?? [];
  if (deviceIps.length === 0) throw new Error("Required --device-ip <ip> is missing");
  if (!values.gateway) throw new Error("Required --gateway <ip> is missing");
  const resolvers = values.resolver ?? [values.gateway];
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").toLowerCase();
  const outDir = values.out ?? `/tmp/noli-android-${scenario}-${stamp}`;

  const peers: AllowedLanPeer[] = (values.peer ?? []).map((entry) => {
    const parsed = parseHostPort(entry, "--peer");
    return { ip: parsed.host, port: parsed.port };
  });
  const lan: LanFixture | undefined = peers.length > 0 ? { peers } : undefined;

  const headscale: HeadscaleFixture | undefined =
    values["control-host"] !== undefined
      ? {
          controlHost: values["control-host"],
          ...(values["control-port"] !== undefined
            ? { controlPort: Number(values["control-port"]) }
            : {}),
          derpEndpoints: (values.derp ?? []).map((entry) => parseHostPort(entry, "--derp")),
          ...(values["browser-host"] !== undefined ? { browserHost: values["browser-host"] } : {}),
          ...(values["stun-port"] !== undefined
            ? { stunPorts: values["stun-port"].map((port) => Number(port)) }
            : {}),
        }
      : undefined;

  return {
    scenario,
    serial: values.serial,
    packageName: values.package,
    browserPackage: values.browser,
    interfaceName: values.interface,
    outDir,
    interactive: values.interactive,
    network: {
      deviceIps,
      gateway: values.gateway,
      resolvers,
      ipv6: values.ipv6,
    },
    lan,
    headscale,
  };
}

/** Evaluates a captured Android Wi-Fi/bridge pcap against one of the non-Tailscale scenarios. */
export function analyzeAndroidScenario(
  pcap: string,
  scenario: AndroidLanScenario,
  options: {
    readonly lan?: LanFixture;
    readonly headscale?: HeadscaleFixture;
    readonly network: Network;
  },
): Verdict {
  const allowlist = scenarioAllowlist(scenario, "android", options);
  const extraTlsPorts: number[] = [];
  if (options.headscale !== undefined) {
    if (options.headscale.controlPort !== undefined) {
      extraTlsPorts.push(options.headscale.controlPort);
    }
    for (const derp of options.headscale.derpEndpoints) {
      extraTlsPorts.push(derp.port);
    }
  }
  return analyze(pcap, { allowlist, extraTlsPorts, network: options.network });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const exec = NodeUtil.promisify(NodeChildProcess.execFile);

async function adb(
  serial: string,
  args: ReadonlyArray<string>,
  timeoutMs = 60_000,
): Promise<string> {
  const { stdout } = await exec("adb", ["-s", serial, ...args], {
    timeout: timeoutMs,
    maxBuffer: 1 << 24,
  });
  return stdout;
}

/** Verifies that the app process remained the same live PID across a suspend window. */
export function assertProcessSurvivedSuspend(
  beforePid: number | null,
  afterPid: number | null,
  phase: string,
): void {
  if (beforePid === null) {
    throw new Error(`${phase}: app process was not running before entering background`);
  }
  if (afterPid === null) {
    throw new Error(
      `${phase}: app process (pid ${beforePid}) died during suspension; silence proves nothing`,
    );
  }
  if (beforePid !== afterPid) {
    throw new Error(
      `${phase}: app process changed pid (${beforePid} -> ${afterPid}) during suspension`,
    );
  }
}

async function resolveAppPid(serial: string, pkg: string): Promise<number | null> {
  const out = (await adb(serial, ["shell", `pidof ${pkg} 2>/dev/null || true`])).trim();
  const first = out.split(/\s+/)[0];
  if (first === undefined || !/^[0-9]+$/.test(first)) return null;
  return Number(first);
}

async function resolvePackageUid(serial: string, pkg: string): Promise<number | null> {
  const out = await adb(serial, ["shell", "pm list packages -U"]);
  const line = out
    .split("\n")
    .map((candidate) => candidate.trim())
    .find((candidate) => candidate.startsWith(`package:${pkg} uid:`));
  if (line === undefined) return null;
  const uid = Number(line.slice(line.lastIndexOf(":") + 1));
  return Number.isInteger(uid) ? uid : null;
}

async function emitPhaseMarker(serial: string, phase: string): Promise<void> {
  const host = `${MARKER_PREFIX}${phase}${MARKER_SUFFIX}`;
  await adb(serial, ["shell", `ping -c 1 -W 1 ${host} >/dev/null 2>&1 || true`]);
  await sleep(1_000);
}

/** Sends control pings as SHELL_UID (2000) so mangle rules mark both IPv4 & IPv6 with CONTROL_DSCP. */
async function emitControlPings(serial: string, ipv6: boolean): Promise<void> {
  await adb(serial, [
    "shell",
    `su ${SHELL_UID} ping -c 2 -W 1 ${CONTROL_IPV4} >/dev/null 2>&1 || true`,
  ]);
  if (ipv6) {
    await adb(serial, [
      "shell",
      `su ${SHELL_UID} ping6 -c 2 -W 1 ${CONTROL_IPV6} >/dev/null 2>&1 || true`,
    ]);
  }
}

async function runMaestroOrPrompt(
  config: AndroidLanRunConfig,
  flowName: string,
  operatorInstruction: string,
): Promise<void> {
  const flowFile = NodePath.join(FLOWS_DIR, `${flowName}.yaml`);
  if (!config.interactive && NodeFS.existsSync(flowFile)) {
    await exec(
      "maestro",
      [
        "--device",
        config.serial,
        "test",
        "--test-output-dir",
        NodePath.join(config.outDir, "maestro", flowName),
        flowFile,
      ],
      { timeout: 5 * 60_000, maxBuffer: 1 << 24 },
    );
    return;
  }
  const rl = NodeReadlinePromises.createInterface({ input: process.stdin, output: process.stdout });
  try {
    await rl.question(`[${config.scenario}] ${operatorInstruction} Press Enter once verified: `);
  } finally {
    rl.close();
  }
}

async function verifyAndroidSetup(
  serial: string,
  appUid: number,
  chainName: string,
): Promise<void> {
  const problems: string[] = [];
  for (const tables of ["iptables", "ip6tables"]) {
    const mangle = await adb(serial, ["shell", `su 0 ${tables} -w -t mangle -nvxL OUTPUT`]);
    const egress = await adb(serial, ["shell", `su 0 ${tables} -w -nvxL ${chainName}`]);
    if (!mangle.includes(`owner UID match ${appUid}`)) {
      problems.push(`${tables} lost app UID ${appUid} DSCP mark`);
    }
    const rejected = egress.split("\n").find((line) => line.includes("REJECT"));
    if (rejected === undefined || Number(rejected.trim().split(/\s+/)[0]) !== 0) {
      problems.push(`${tables} saw app traffic attempt an uncaptured interface`);
    }
  }
  if (problems.length > 0) {
    throw new Error(`Android LAN capture setup broke: ${problems.join("; ")}`);
  }
}

/** Runs a live Android capture for `config.scenario`, pulls the pcap, and writes the report. */
export async function runAndroidScenario(config: AndroidLanRunConfig): Promise<number> {
  NodeFS.mkdirSync(config.outDir, { recursive: true, mode: 0o700 });
  const allowlist = scenarioAllowlist(config.scenario, "android", {
    lan: config.lan,
    headscale: config.headscale,
  });
  const network = buildAndroidLanNetwork(config.network);
  const appUid = await resolvePackageUid(config.serial, config.packageName);
  if (appUid === null) {
    throw new Error(`${config.packageName} is not installed on ${config.serial}`);
  }
  const browserUid = await resolvePackageUid(config.serial, config.browserPackage);
  const chainName = `${EGRESS_CHAIN}_${process.pid}`;
  const rules = buildAndroidMangleRules({
    appUid,
    browserUid,
    interfaceName: config.interfaceName,
    chainName,
  });

  const remotePcap = `/data/local/tmp/noli-${config.scenario}-${process.pid}.pcap`;
  const remotePidFile = `/data/local/tmp/noli-${config.scenario}-${process.pid}.pid`;
  const localPcap = NodePath.join(config.outDir, `${config.scenario}.pcap`);
  const reportPath = NodePath.join(config.outDir, `${config.scenario}-report.md`);

  let capture: NodeChildProcess.ChildProcess | null = null;
  let pulledPcap = false;
  let suspendedBeforePid: number | null = null;
  const hasIpv6 = network.families.includes("IPv6");
  const launchApp = () =>
    adb(config.serial, ["shell", `am start -W -n ${config.packageName}/.MainActivity`]);

  try {
    for (const rule of rules.install) {
      await adb(config.serial, ["shell", `su 0 ${rule}`]);
    }

    capture = NodeChildProcess.spawn(
      "adb",
      buildAndroidAdbCaptureArgv({
        serial: config.serial,
        interfaceName: config.interfaceName,
        outputPath: remotePcap,
        pidFile: remotePidFile,
      }),
      { stdio: ["ignore", "pipe", "pipe"] },
    );

    await sleep(2_000);
    const pidOut = (
      await adb(config.serial, ["shell", `su 0 cat ${remotePidFile} 2>/dev/null || true`])
    ).trim();
    if (!/^[0-9]+$/.test(pidOut)) {
      throw new Error(`tcpdump did not write a valid PID on ${config.interfaceName}`);
    }
    const commOut = (
      await adb(config.serial, [
        "shell",
        `su 0 sh -c 'ps -p ${pidOut} -o comm= 2>/dev/null || true'`,
      ])
    ).trim();
    const fileExists = (
      await adb(config.serial, ["shell", `su 0 sh -c '[ -f ${remotePcap} ] && echo ok || true'`])
    ).trim();
    if (!commOut.includes("tcpdump") || fileExists !== "ok") {
      throw new Error(
        `tcpdump startup check failed (pid=${pidOut}, comm="${commOut}", pcap=${fileExists})`,
      );
    }
    await emitControlPings(config.serial, hasIpv6);

    for (const phase of allowlist.phases) {
      if (phase.phase === "suspend" || phase.phase === "suspended") {
        // Stop browser before suspension so later phases never see stray browser traffic.
        await adb(config.serial, ["shell", `am force-stop ${config.browserPackage} || true`]);
        suspendedBeforePid = await resolveAppPid(config.serial, config.packageName);
        if (suspendedBeforePid === null) {
          throw new Error(`${phase.phase}: ${config.packageName} was not running before suspend`);
        }
        // Background the live process and let teardown settle BEFORE emitting the suspend marker.
        await adb(config.serial, ["shell", "input", "keyevent", "KEYCODE_HOME"]);
        await sleep(2_000);
        await emitPhaseMarker(config.serial, phase.phase);
        await sleep((phase.minSeconds + 5) * 1_000);
        const afterPid = await resolveAppPid(config.serial, config.packageName);
        assertProcessSurvivedSuspend(suspendedBeforePid, afterPid, phase.phase);
        continue;
      } else if (phase.phase === "disabling") {
        // Close the silent suspended phase FIRST, verify process continuity, then foreground & disable.
        await emitPhaseMarker(config.serial, phase.phase);
        if (suspendedBeforePid !== null) {
          const beforeResumePid = await resolveAppPid(config.serial, config.packageName);
          assertProcessSurvivedSuspend(suspendedBeforePid, beforeResumePid, "disabling");
        }
        await launchApp();
        await runMaestroOrPrompt(
          config,
          "mesh-disable",
          "Turn off Noli Mesh (and verify both Local network and Remote access are off).",
        );
        await sleep(2_000);
      } else if (phase.phase === "disabled") {
        // Already turned off during `disabling` (suspend-disable) or never enabled (launch-disabled).
        await emitPhaseMarker(config.serial, phase.phase);
      } else {
        await emitPhaseMarker(config.serial, phase.phase);
        if (phase.phase === "launch") {
          await launchApp();
        } else if (phase.phase === "active") {
          await launchApp();
          const activePrompt =
            config.lan !== undefined && config.headscale !== undefined
              ? `Enable Local network, pair/exchange with the LAN fixture peer, and enroll Headscale (${config.headscale.controlHost}) via pre-auth key (do not leave sign-in pending).`
              : config.headscale !== undefined
                ? `Configure Headscale (${config.headscale.controlHost}), enroll via pre-auth key (do not leave sign-in pending), and verify an active exchange.`
                : "Enable Local network, discover the LAN fixture peer, and complete an active paired exchange.";
          await runMaestroOrPrompt(config, "suspend-disable-active", activePrompt);
        } else if (phase.phase === "lan_only") {
          await launchApp();
          await runMaestroOrPrompt(
            config,
            "lan-only",
            "Enable Local network, discover the LAN fixture peer, and complete an active paired exchange.",
          );
        } else if (phase.phase === "headscale_firstrun") {
          await launchApp();
          await runMaestroOrPrompt(
            config,
            "headscale-firstrun",
            `Configure Headscale (${config.headscale?.controlHost ?? "fixture"}) and enroll via pre-auth key (or browser if --browser-host was passed).`,
          );
        } else if (phase.phase === "headscale_mesh") {
          await runMaestroOrPrompt(
            config,
            "headscale-mesh",
            `Verify enrolled Headscale node is exchanging traffic with ${config.headscale?.controlHost ?? "fixture"}.`,
          );
        }
      }
      await sleep((phase.minSeconds + 5) * 1_000);
    }

    await emitControlPings(config.serial, hasIpv6);
    await emitPhaseMarker(config.serial, END_PHASE);
    await verifyAndroidSetup(config.serial, appUid, chainName);
  } finally {
    await adb(config.serial, [
      "shell",
      `su 0 sh -c 'if [ -f ${remotePidFile} ]; then kill -INT $(cat ${remotePidFile}) 2>/dev/null || true; rm -f ${remotePidFile}; fi'`,
    ]).catch(() => undefined);
    capture?.kill("SIGINT");
    await sleep(1_500);
    for (const rule of rules.teardown) {
      await adb(config.serial, ["shell", `su 0 ${rule}`]).catch(() => undefined);
    }
    if (!pulledPcap) {
      await adb(config.serial, ["pull", remotePcap, localPcap])
        .then(() => {
          pulledPcap = true;
        })
        .catch(() => undefined);
      await adb(config.serial, ["shell", `su 0 rm -f ${remotePcap}`]).catch(() => undefined);
    }
  }

  if (!pulledPcap) {
    throw new Error(`failed to pull capture ${remotePcap} from ${config.serial}`);
  }

  const verdict = analyzeAndroidScenario(localPcap, config.scenario, {
    lan: config.lan,
    headscale: config.headscale,
    network,
  });
  const report = formatReport(verdict);
  NodeFS.writeFileSync(reportPath, report);
  console.log(report);
  console.log(`report: ${reportPath}`);
  return verdict.failures.length > 0 ? 1 : verdict.review.length > 0 ? 3 : 0;
}

if (process.argv[1] === import.meta.filename) {
  runAndroidScenario(parseAndroidScenarioArgs(process.argv.slice(2)))
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(2);
    });
}
