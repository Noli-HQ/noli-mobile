// oxlint-disable effecttsgo/node-builtin-import -- A script run by hand at promotion.
/**
 * Judges an emulator capture against .noli-port/outbound-allowed.json (README.md):
 * `node apps/mobile/e2e/android-outbound/analyze.mts <capture.pcap> [report.md]`. Needs tshark,
 * run with name resolution off, so reading the capture looks nothing up.
 */
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { forPlatform, readAllowlist } from "../../../../scripts/lib/outbound-allowlist.ts";
import {
  formatReport,
  judge,
  type Network,
  packetsFrom,
  TSHARK_FIELDS,
  type Verdict,
} from "./outbound.mts";

const ROOT = NodePath.resolve(import.meta.dirname, "../../../..");
export const ALLOWLIST = NodePath.join(ROOT, ".noli-port/outbound-allowed.json");
// Streams on these ports speak TLS too, so their server names are read like 443's.
const TLS_PORTS = [8010, 8443];

export function analyze(
  pcap: string,
  options: {
    readonly allowlist?: import("../../../../scripts/lib/outbound-allowlist.ts").OutboundAllowlist;
    readonly extraTlsPorts?: ReadonlyArray<number>;
    readonly network?: Network;
  } = {},
): Verdict {
  const resolved =
    options.allowlist !== undefined
      ? { allowlist: options.allowlist, problems: [] as string[] }
      : readAllowlist(NodeFS.readFileSync(ALLOWLIST, "utf8"));
  if (resolved.allowlist === null) {
    return {
      failures: resolved.problems.map((problem) => `the allowlist: ${problem}`),
      phases: [],
      review: [],
    };
  }
  const tlsPorts = [...new Set([...TLS_PORTS, ...(options.extraTlsPorts ?? [])])];
  const tshark = NodeChildProcess.spawnSync(
    "tshark",
    [
      "-n",
      "-r",
      pcap,
      ...tlsPorts.flatMap((port) => ["-d", `tcp.port==${port},tls`]),
      "-T",
      "fields",
      "-E",
      "separator=/t",
      "-E",
      "occurrence=a",
      "-E",
      "aggregator=|",
      ...TSHARK_FIELDS.flatMap((field) => ["-e", field]),
    ],
    { encoding: "utf8", maxBuffer: 1 << 30 },
  );
  if (tshark.error !== undefined || tshark.status !== 0) {
    const reason = tshark.error?.message ?? tshark.stderr.trim().split("\n").slice(-3).join(" ");
    return { failures: [`tshark could not read the capture: ${reason}`], phases: [], review: [] };
  }
  return judge(
    packetsFrom(tshark.stdout),
    options.allowlist !== undefined
      ? resolved.allowlist
      : forPlatform(resolved.allowlist, "android"),
    options.network,
  );
}

/** Writes the report next to the capture (or to `report`), prints it, and returns the exit code. */
export function analyzeAndReport(
  pcap: string,
  report = pcap.replace(/\.pcap$/, "") + "-report.md",
): number {
  const verdict = analyze(pcap);
  const text = formatReport(verdict);
  NodeFS.writeFileSync(report, text);
  console.log(text);
  console.log(`report: ${report}`);
  // A pass that still needs a person's review isn't a plain pass to a script either.
  return verdict.failures.length > 0 ? 1 : verdict.review.length > 0 ? 3 : 0;
}

if (process.argv[1] === import.meta.filename) {
  const [pcap, report] = process.argv.slice(2);
  if (pcap === undefined) {
    console.error(
      "usage: node apps/mobile/e2e/android-outbound/analyze.mts <capture.pcap> [report.md]",
    );
    process.exit(2);
  }
  process.exit(analyzeAndReport(pcap, report));
}
