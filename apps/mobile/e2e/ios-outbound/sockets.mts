import * as NodeNet from "node:net";

import type { Packet } from "../android-outbound/outbound.mts";
import type { Process } from "./pktap.mts";

/** One established TCP socket of the simulator app, and the interval in which lsof saw it. */
export interface SocketSample {
  readonly local: string;
  readonly remote: string;
  readonly from: number;
  readonly to: number;
}

function endpoint(value: string) {
  const match = /^(?:\[([a-fA-F0-9:]+)\]|([0-9.]+)):(\d{1,5})$/.exec(value);
  if (!match) return null;
  const address = match[1] ?? match[2]!;
  const port = Number(match[3]);
  const family = NodeNet.isIP(address);
  if (!family || port < 1 || port > 65535) return null;
  return { address, port, family };
}

/** lsof -nP -a -p <app pid> -iTCP -sTCP:ESTABLISHED -Fpn. Ignore incomplete observations. */
export function establishedSockets(output: string, pid: number, from: number, to: number) {
  const samples: SocketSample[] = [];
  let owned = false;
  for (const line of output.split("\n")) {
    if (line.startsWith("p")) owned = line === `p${pid}`;
    if (!owned || !line.startsWith("n")) continue;
    const [local, remote, extra] = line.slice(1).split("->");
    if (extra === undefined && local && remote && endpoint(local) && endpoint(remote)) {
      samples.push({ local: local.toLowerCase(), remote: remote.toLowerCase(), from, to });
    }
  }
  return samples;
}

export function appSockets(processes: ReadonlyArray<Process>) {
  return processes.flatMap((process) =>
    process.party === "app" && process.path.endsWith("/Noli.app/Noli")
      ? (process.sockets ?? []).filter(
          (s) => process.from <= s.from && s.from <= s.to && s.to <= process.to,
        )
      : [],
  );
}

/** Include only exact observed endpoints. An address or port alone could be shared with the Mac. */
export function socketFilters(samples: ReadonlyArray<SocketSample>) {
  const filters = new Set<string>();
  for (const { local, remote } of samples) {
    const a = endpoint(local);
    const b = endpoint(remote);
    if (!a || !b || a.family !== b.family) continue;
    const ip = a.family === 4 ? "ip" : "ipv6";
    const direction = (src: typeof a, dst: typeof b) =>
      `(${ip}.src == ${src.address} && ${ip}.dst == ${dst.address} && tcp.srcport == ${src.port} && tcp.dstport == ${dst.port})`;
    filters.add(direction(a, b));
    filters.add(direction(b, a));
  }
  return [...filters];
}

const key = (local: string, remote: string) => `${local}->${remote}`;
const address = (ip: string, port: number | null) =>
  ip.includes(":") ? `[${ip.toLowerCase()}]:${port}` : `${ip}:${port}`;

/** PKTAP can omit every PID on a TCP stream. Require a local SYN, matching endpoints and an
 * established socket observed entirely inside that stream. Never override a process attribution. */
export function observedStreams(
  chronological: ReadonlyArray<{ packet: Packet; stream: number | null; named: boolean }>,
  samples: ReadonlyArray<SocketSample>,
): ReadonlySet<number> {
  const matched = new Set<number>();
  if (!samples.length) return matched;
  const streams = new Map<number, { start: number; last: number; close: number; tuple: string }>();
  const named = new Set<number>();
  for (const { packet, stream, named: hasOwner } of chronological) {
    if (stream === null || packet.protocol !== "tcp") continue;
    if (hasOwner) named.add(stream);
    const src = address(packet.src, packet.srcPort);
    const dst = address(packet.dst, packet.dstPort);
    if (packet.syn && !packet.ack && !streams.has(stream)) {
      streams.set(stream, {
        start: packet.time,
        last: packet.time,
        close: Infinity,
        tuple: key(src, dst),
      });
    }
    const flow = streams.get(stream);
    if (!flow) continue;
    if (flow.tuple !== key(src, dst) && flow.tuple !== key(dst, src)) named.add(stream);
    flow.last = Math.max(flow.last, packet.time);
    if (packet.close) flow.close = Math.min(flow.close, packet.time);
  }
  // Compare an observation against every stream, including those with a PID. If two
  // lifetimes overlap for the same endpoints, the sample cannot distinguish them.
  for (const sample of samples) {
    const tuple = key(sample.local, sample.remote);
    let candidate: number | null = null;
    for (const [stream, flow] of streams) {
      if (
        flow.tuple !== tuple ||
        flow.start > sample.from ||
        Math.min(flow.last, flow.close) < sample.to
      )
        continue;
      if (candidate !== null) {
        candidate = null;
        break;
      }
      candidate = stream;
    }
    if (candidate !== null && !named.has(candidate)) matched.add(candidate);
  }
  return matched;
}
