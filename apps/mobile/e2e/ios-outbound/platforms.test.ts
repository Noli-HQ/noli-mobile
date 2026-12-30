import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { forPlatform, readAllowlist } from "../../../../scripts/lib/outbound-allowlist.ts";

const { allowlist } = readAllowlist(
  NodeFS.readFileSync(
    NodePath.join(import.meta.dirname, "../../../../.noli-port/outbound-allowed.json"),
    "utf8",
  ),
);

describe("one allowlist for Android and iOS", () => {
  it("is read cleanly", () => {
    expect(allowlist).not.toBeNull();
  });

  it("gives both platforms every host, the browser's page, the port mapping and the phases", () => {
    const android = forPlatform(allowlist!, "android");
    const ios = forPlatform(allowlist!, "ios");
    expect(ios.hosts).toEqual(android.hosts);
    expect(ios.browser).toEqual(android.browser);
    expect(ios.gateway).toEqual(android.gateway);
    const shape = ({ phase, appTraffic, minSeconds }: (typeof android.phases)[number]) => ({
      phase,
      appTraffic,
      minSeconds,
    });
    expect(ios.phases.map(shape)).toEqual(android.phases.map(shape));
  });

  it("differs only in the pinned minimums: iOS's low floors, and an exchange on both", () => {
    const minimums = (platform: "android" | "ios") =>
      Object.fromEntries(
        forPlatform(allowlist!, platform).phases.map((phase) => [
          phase.phase,
          [phase.minAppBytesIn, phase.exchange ?? null],
        ]),
      );
    const android = minimums("android");
    const ios = minimums("ios");
    expect(ios.firstrun).toEqual([500, "controlplane.tailscale.com"]);
    expect(ios.mesh).toEqual([500, "controlplane.tailscale.com"]);
    expect(android.firstrun![1]).toBe("controlplane.tailscale.com");
    expect(android.mesh![1]).toBe("controlplane.tailscale.com");
    for (const phase of ["launch", "radio", "openvsx", "browse"]) {
      expect(ios[phase]).toEqual(android[phase]);
    }
  });

  it("retains mDNSResponder _noli-mesh._tcp queries in iOS pktap displayFilter and notes DNS attribution limits", async () => {
    const { displayFilter } = await import("./analyze.mts");
    const { macNetwork, pktapPacketsFrom } = await import("./pktap.mts");
    const { scenarioAllowlist } = await import("../../../../scripts/lib/outbound-allowlist.ts");
    const { judge } = await import("../android-outbound/outbound.mts");

    const filter = displayFilter([100], { tcp: [], udp: [] });
    expect(filter).toContain('matches "(?i)_noli-mesh\\\\._tcp"');
    expect(filter).toContain("mDNSResponder");

    const network = macNetwork({
      addresses: ["192.168.1.20"],
      resolvers: ["192.168.1.1"],
      gateway: "192.168.1.1",
      router: ["192.168.1.1"],
      ipv6: false,
    });
    const hs = scenarioAllowlist("headscale", "ios", {
      headscale: { controlHost: "hs.example.com", controlPort: 8443, derpEndpoints: [] },
    });
    const marker = (name: string, time: number) => ({
      time,
      src: "192.168.1.20",
      dst: "192.168.1.1",
      dscp: 0,
      protocol: "udp" as const,
      srcPort: 40000,
      dstPort: 53,
      payload: 30,
      syn: false,
      ack: false,
      close: false,
      closeRecord: false,
      queries: [`noli-gate-phase-${name}.invalid`],
      answer: null,
      sni: null,
      host: null,
      natPmp: null,
      party: "system" as const,
    });
    const verdict = judge(
      {
        packets: [
          marker("launch", 10),
          marker("headscale_firstrun", 50),
          marker("headscale_mesh", 75),
          marker("suspend", 105),
          marker("end", 135),
        ],
        unreadable: 0,
      },
      hs,
      network,
    );
    expect(verdict.notes).toBeDefined();
    expect(verdict.notes?.[0]).toContain("cannot be attributed per-app");
    expect(pktapPacketsFrom("", [], network).packets).toEqual([]);
  });
});
