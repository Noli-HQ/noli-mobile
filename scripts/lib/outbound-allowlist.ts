/**
 * The dynamic outbound gate's allowlist (.noli-port/outbound-allowed.json): read by the gate on
 * Android and iOS (apps/mobile/e2e/android-outbound, ios-outbound), and checked on every pull
 * request by the static gate. One list for both platforms; only their minimums differ.
 */
import { OPEN_VSX_HOSTS, RADIO_CONTACTED_HOSTS } from "./outbound-hosts.ts";

export type Transport = "tcp" | "udp";

export interface AllowedLanPeer {
  readonly ip: string;
  readonly port: number;
}

export interface AllowedPhase {
  readonly phase: string;
  /** Whether the app must reach out in this phase: a capture where it doesn't proves nothing. */
  readonly appTraffic: boolean;
  /** The shortest the phase may be, so a shortened capture can't pass. */
  readonly minSeconds: number;
  /** What the app must receive in the phase, proof that it did what the phase asks. */
  readonly minAppBytesIn: number;
  /** A host the app must complete an exchange with in the phase: a connection that got bytes back. */
  readonly exchange?: string;
  /** Ports that satisfy the completed-exchange check (defaults to [80, 443]). */
  readonly exchangePorts?: ReadonlyArray<number>;
  /**
   * When `true`, requires a locally originated `_noli-mesh._tcp` mDNS query; when `"optional"`,
   * permits one without requiring it (e.g. transient `disabling`); otherwise forbids them.
   */
  readonly mdns?: boolean | "optional";
  /** Authorized fixture RFC 1918 IPv4 TCP endpoints (used only in lan-only scenario). */
  readonly allowedPeers?: ReadonlyArray<AllowedLanPeer>;
  /** Hosts or wildcards that must never be contacted (or looked up on Android) during this phase. */
  readonly forbiddenHosts?: ReadonlyArray<string>;
  readonly steps: string;
  readonly why: string;
}

export interface AllowedHost {
  readonly phase: string;
  /** A host name, or `*.suffix` for any host below it. */
  readonly name: string;
  readonly transport: ReadonlyArray<Transport>;
  /** Optional explicit destination port allowlist (when omitted, any port is allowed). */
  readonly ports?: ReadonlyArray<number>;
  readonly why: string;
}

/** A host the system browser must load in a phase; it may open connections in no other phase. */
export interface BrowserHost {
  readonly phase: string;
  readonly name: string;
  readonly why: string;
}

/**
 * NAT-PMP requests the app may send its default gateway in a phase (Mesh Core's port mapping): only
 * these opcodes, to this port, and never past the local network. Always reported.
 */
export interface GatewayRequest {
  readonly phase: string;
  readonly port: number;
  readonly opcodes: ReadonlyArray<number>;
  readonly why: string;
}

/**
 * A lookup nothing reached that a person has reviewed and found to be Android's own, not the app's.
 * It reports as reviewed rather than pending. No phase lists it, so any app connection to it, or a
 * lookup of it the app marks (its own DNS client), still fails. A lookup through Android's resolver
 * can't be told apart, which is what the review settled.
 */
export interface ReviewedLookup {
  readonly name: string;
  readonly why: string;
  /** When it was reviewed (YYYY-MM-DD). */
  readonly reviewed: string;
}

export interface OutboundAllowlist {
  readonly phases: ReadonlyArray<AllowedPhase>;
  readonly hosts: ReadonlyArray<AllowedHost>;
  readonly browser: ReadonlyArray<BrowserHost>;
  readonly gateway: ReadonlyArray<GatewayRequest>;
  readonly reviewed: ReadonlyArray<ReviewedLookup>;
}

const CONTROL_PLANE = "controlplane.tailscale.com";

// The gate's policy, so the allowlist can document and tighten it but never weaken it unseen:
// each phase in order, whether the app must show traffic, the least it may last and receive, and
// the only hosts it may reach, all over TCP. Changing any of it is a code change.
const POLICY: ReadonlyArray<{
  readonly phase: string;
  readonly appTraffic: boolean;
  readonly minSeconds: number;
  readonly minAppBytesIn: number;
  readonly hosts: ReadonlyArray<string>;
}> = [
  { phase: "launch", appTraffic: false, minSeconds: 110, minAppBytesIn: 0, hosts: [] },
  {
    phase: "firstrun",
    appTraffic: true,
    minSeconds: 20,
    minAppBytesIn: 1_000,
    hosts: [CONTROL_PLANE],
  },
  {
    phase: "radio",
    appTraffic: true,
    minSeconds: 45,
    minAppBytesIn: 100_000,
    hosts: RADIO_CONTACTED_HOSTS,
  },
  {
    phase: "openvsx",
    appTraffic: true,
    minSeconds: 10,
    minAppBytesIn: 10_000,
    hosts: OPEN_VSX_HOSTS,
  },
  { phase: "browse", appTraffic: false, minSeconds: 30, minAppBytesIn: 0, hosts: [] },
  { phase: "mesh", appTraffic: true, minSeconds: 50, minAppBytesIn: 1_000, hosts: [CONTROL_PLANE] },
];
export type Platform = "android" | "ios";
// Each platform's minimums where they differ from the allowlist's own, which they replace: the JSON
// tightens Android's floors, and these pin iOS's. On iOS, Mesh Core can reuse what it fetched before
// and receive under a kilobyte, so its floor is low, and a completed exchange with the control
// plane, on either platform, keeps a SYN alone from passing.
const PLATFORM_MINIMUMS: Readonly<
  Record<Platform, Readonly<Record<string, { minAppBytesIn?: number; exchange?: string }>>>
> = {
  android: { firstrun: { exchange: CONTROL_PLANE }, mesh: { exchange: CONTROL_PLANE } },
  ios: {
    firstrun: { minAppBytesIn: 500, exchange: CONTROL_PLANE },
    mesh: { minAppBytesIn: 500, exchange: CONTROL_PLANE },
  },
};

/** The allowlist as a platform's gate judges it: the same hosts, its own pinned minimums. */
export function forPlatform(allowlist: OutboundAllowlist, platform: Platform): OutboundAllowlist {
  return {
    ...allowlist,
    phases: allowlist.phases.map((phase) => ({
      ...phase,
      ...PLATFORM_MINIMUMS[platform][phase.phase],
    })),
  };
}

const BROWSER_POLICY = [{ phase: "firstrun", name: "login.tailscale.com" }];
// NAT-PMP's External Address (0) and Map UDP (1) requests on its port, while Mesh is on. Mesh Core
// keeps Tailscale's standard port mapping, before sign-in too, by the owner's decision.
const GATEWAY_POLICY = ["firstrun", "mesh"].map((phase) => `${phase} 5351 0,1`);
// Lookups a person reviewed and found to be Android's own (the allowlist gives why and when).
const REVIEWED_POLICY = ["digitalassetlinks.googleapis.com", "geomobileservices-pa.googleapis.com"];

// A real calendar date (YYYY-MM-DD).
const isCalendarDate = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return days !== undefined && day >= 1 && day <= days;
};
const isText = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "";
const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const sameSet = (a: ReadonlyArray<string>, b: ReadonlyArray<string>) =>
  a.length === b.length && new Set(a).size === a.length && a.every((item) => b.includes(item));

/** Parses the allowlist and lists everything wrong with it; the allowlist is null when unusable. */
export function readAllowlist(text: string): {
  readonly allowlist: OutboundAllowlist | null;
  readonly problems: ReadonlyArray<string>;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (cause) {
    return { allowlist: null, problems: [`not JSON: ${String(cause)}`] };
  }
  if (!isRecord(parsed)) return { allowlist: null, problems: ["not an object"] };
  const problems: string[] = [];
  const list = (name: string) => {
    const value = parsed[name];
    if (!Array.isArray(value)) problems.push(`no ${name} list`);
    return Array.isArray(value) ? (value as unknown[]) : [];
  };

  // Only the known fields: anything else, an exchange say, is the pinned table's to set.
  const phases = list("phases")
    .filter((phase, index): phase is AllowedPhase => {
      const valid =
        isRecord(phase) &&
        isText(phase.phase) &&
        typeof phase.appTraffic === "boolean" &&
        isCount(phase.minSeconds) &&
        isCount(phase.minAppBytesIn) &&
        isText(phase.steps) &&
        isText(phase.why);
      if (!valid)
        problems.push(
          `phase ${index}: needs phase, appTraffic, minSeconds, minAppBytesIn, steps and why`,
        );
      return valid;
    })
    .map(({ phase, appTraffic, minSeconds, minAppBytesIn, steps, why }) => ({
      phase,
      appTraffic,
      minSeconds,
      minAppBytesIn,
      steps,
      why,
    }));
  const hosts = list("hosts").filter((host, index): host is AllowedHost => {
    const valid =
      isRecord(host) &&
      isText(host.phase) &&
      isText(host.name) &&
      isText(host.why) &&
      Array.isArray(host.transport) &&
      host.transport.length > 0 &&
      host.transport.every((transport) => transport === "tcp" || transport === "udp");
    if (!valid) problems.push(`host ${index}: needs phase, name, transport (tcp, udp) and why`);
    return valid;
  });
  const gateway = list("gateway").filter((request, index): request is GatewayRequest => {
    const valid =
      isRecord(request) &&
      isText(request.phase) &&
      isCount(request.port) &&
      Array.isArray(request.opcodes) &&
      request.opcodes.every(isCount) &&
      isText(request.why);
    if (!valid) problems.push(`gateway request ${index}: needs phase, port, opcodes and why`);
    return valid;
  });
  const reviewed = list("reviewed").filter((lookup, index): lookup is ReviewedLookup => {
    const valid =
      isRecord(lookup) &&
      isText(lookup.name) &&
      isText(lookup.why) &&
      typeof lookup.reviewed === "string" &&
      isCalendarDate(lookup.reviewed);
    if (!valid)
      problems.push(`reviewed lookup ${index}: needs name, why and reviewed (YYYY-MM-DD)`);
    return valid;
  });
  const browser = list("browser").filter((host, index): host is BrowserHost => {
    const valid = isRecord(host) && isText(host.phase) && isText(host.name) && isText(host.why);
    if (!valid) problems.push(`browser host ${index}: needs phase, name and why`);
    return valid;
  });

  const order = phases.map((phase) => phase.phase);
  const expected = POLICY.map((phase) => phase.phase);
  if (order.length !== expected.length || order.some((name, index) => name !== expected[index])) {
    problems.push(`its phases are [${order.join(", ")}], not the gate's [${expected.join(", ")}]`);
  }
  for (const policy of POLICY) {
    const phase = phases.find((candidate) => candidate.phase === policy.phase);
    if (phase === undefined) continue;
    if (phase.appTraffic !== policy.appTraffic) {
      problems.push(`${policy.phase}: appTraffic must be ${policy.appTraffic}`);
    }
    if (phase.minSeconds < policy.minSeconds) {
      problems.push(`${policy.phase}: minSeconds may not be below ${policy.minSeconds}`);
    }
    if (phase.minAppBytesIn < policy.minAppBytesIn) {
      problems.push(`${policy.phase}: minAppBytesIn may not be below ${policy.minAppBytesIn}`);
    }
    const listed = hosts.filter((host) => host.phase === policy.phase).map((host) => host.name);
    if (!sameSet(listed, policy.hosts)) {
      problems.push(
        `${policy.phase}: lists [${listed.join(", ")}], not the gate's [${policy.hosts.join(", ")}]`,
      );
    }
  }
  const policyPhases = new Set(POLICY.map((policy) => policy.phase));
  for (const entry of [...hosts, ...browser, ...gateway]) {
    if (!policyPhases.has(entry.phase))
      problems.push(`${entry.phase}: not one of the gate's phases`);
  }
  for (const host of hosts) {
    if (host.transport.join() !== "tcp")
      problems.push(`${host.phase} ${host.name}: only tcp is allowed`);
  }
  const browserKeys = browser.map((host) => `${host.phase} ${host.name}`);
  if (
    !sameSet(
      browserKeys,
      BROWSER_POLICY.map((host) => `${host.phase} ${host.name}`),
    )
  ) {
    problems.push(`its browser list is [${browserKeys.join(", ")}], not the gate's sign-in page`);
  }
  const gatewayKeys = gateway.map(
    (request) => `${request.phase} ${request.port} ${request.opcodes.join()}`,
  );
  if (!sameSet(gatewayKeys, GATEWAY_POLICY)) {
    problems.push(
      `its gateway list is [${gatewayKeys.join("; ")}], not the gate's NAT-PMP requests`,
    );
  }
  const reviewedNames = reviewed.map((lookup) => lookup.name);
  if (!sameSet(reviewedNames, REVIEWED_POLICY)) {
    problems.push(
      `its reviewed lookups are [${reviewedNames.join(", ")}], not the gate's [${REVIEWED_POLICY.join(", ")}]`,
    );
  }
  return {
    allowlist: problems.length === 0 ? { phases, hosts, browser, gateway, reviewed } : null,
    problems,
  };
}

export type OutboundScenario =
  | "launch-disabled"
  | "tailscale"
  | "lan-only"
  | "headscale"
  | "suspend-disable";

export interface LanFixture {
  readonly peers: ReadonlyArray<AllowedLanPeer>;
}

export interface HeadscaleFixture {
  readonly controlHost: string;
  readonly controlPort?: number;
  readonly derpEndpoints: ReadonlyArray<{ readonly host: string; readonly port: number }>;
  readonly browserHost?: string;
  readonly stunPorts?: ReadonlyArray<number>;
}

const TAILSCALE_FORBIDDEN = [
  "tailscale.com",
  "*.tailscale.com",
  "tailscale.io",
  "*.tailscale.io",
] as const;

export function isRfc1918Ipv4(ip: string): boolean {
  const parts = ip.split(".");
  if (parts.length !== 4) return false;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(part)) return false;
    const value = Number(part);
    if (value < 0 || value > 255) return false;
    octets.push(value);
  }
  const [a, b] = octets;
  return a === 10 || (a === 172 && b! >= 16 && b! <= 31) || (a === 192 && b === 168);
}

function isTailscaleDomain(host: string): boolean {
  const lower = host.toLowerCase().replace(/\.$/, "");
  return (
    lower === "tailscale.com" ||
    lower.endsWith(".tailscale.com") ||
    lower === "tailscale.io" ||
    lower.endsWith(".tailscale.io")
  );
}

function validatePort(port: number, what: string): number {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new RangeError(`${what} port must be 1..65535, got ${port}`);
  }
  return port;
}

/**
 * Builds the dynamic outbound allowlist for one of the 5 audited scenarios.
 * The `tailscale` scenario preserves the existing `.noli-port/outbound-allowed.json` policy
 * strictly untouched (`forPlatform`).
 */
export function scenarioAllowlist(
  scenario: OutboundScenario,
  platform: Platform,
  options: {
    readonly base?: OutboundAllowlist;
    readonly lan?: LanFixture;
    readonly headscale?: HeadscaleFixture;
  } = {},
): OutboundAllowlist {
  if (scenario === "tailscale") {
    if (options.base === undefined) {
      throw new Error("tailscale scenario requires the base allowlist from outbound-allowed.json");
    }
    return forPlatform(options.base, platform);
  }
  if (scenario === "launch-disabled") {
    return {
      phases: [
        {
          phase: "launch",
          appTraffic: false,
          minSeconds: 60,
          minAppBytesIn: 0,
          forbiddenHosts: TAILSCALE_FORBIDDEN,
          steps: "Fresh install launched to Welcome and left idle.",
          why: "No Mesh or mDNS traffic before user opt-in.",
        },
        {
          phase: "disabled",
          appTraffic: false,
          minSeconds: 30,
          minAppBytesIn: 0,
          forbiddenHosts: TAILSCALE_FORBIDDEN,
          steps: "App open with Mesh disabled.",
          why: "Disabled Mesh emits zero Tailscale or local discovery traffic.",
        },
      ],
      hosts: [],
      browser: [],
      gateway: [],
      reviewed: options.base?.reviewed ?? [],
    };
  }
  const validateLanPeer = (peer: AllowedLanPeer, label: string) => {
    if (!isRfc1918Ipv4(peer.ip)) {
      throw new Error(`${label} fixture peer IP must be RFC 1918 IPv4, got ${peer.ip}`);
    }
    validatePort(peer.port, `${label} fixture peer`);
  };
  if (scenario === "lan-only") {
    const peers = options.lan?.peers ?? [];
    if (peers.length === 0) {
      throw new Error("lan-only scenario requires at least one fixture peer");
    }
    for (const peer of peers) validateLanPeer(peer, "lan-only");
    return {
      phases: [
        {
          phase: "launch",
          appTraffic: false,
          minSeconds: 30,
          minAppBytesIn: 0,
          forbiddenHosts: TAILSCALE_FORBIDDEN,
          steps: "Fresh install launched before enabling local network.",
          why: "Zero mDNS or Tailscale packets before explicit LAN opt-in.",
        },
        {
          phase: "lan_only",
          appTraffic: true,
          minSeconds: 20,
          minAppBytesIn: platform === "ios" ? 500 : 1_000,
          mdns: true,
          allowedPeers: peers,
          forbiddenHosts: TAILSCALE_FORBIDDEN,
          steps:
            "Local network enabled, fixture discovered via _noli-mesh._tcp, paired peer dialed.",
          why: "LAN-only mode uses local mDNS and RFC 1918 TLS with zero Tailscale traffic.",
        },
        {
          phase: "suspend",
          appTraffic: false,
          minSeconds: 20,
          minAppBytesIn: 0,
          mdns: false,
          forbiddenHosts: TAILSCALE_FORBIDDEN,
          steps: "App backgrounded (live process) while LAN-only mode is active.",
          why: "Backgrounding stops mDNS browsing and closes LAN sockets.",
        },
      ],
      hosts: [],
      browser: [],
      gateway: [],
      reviewed: options.base?.reviewed ?? [],
    };
  }
  const buildHeadscaleFixture = (
    hs: HeadscaleFixture,
    controlPhases: ReadonlyArray<string>,
    derpPhases: ReadonlyArray<string>,
  ) => {
    if (!isText(hs.controlHost)) {
      throw new Error("headscale scenario requires a fixture controlHost");
    }
    if (isTailscaleDomain(hs.controlHost)) {
      throw new Error(`headscale controlHost cannot be a Tailscale domain: ${hs.controlHost}`);
    }
    const controlPort = validatePort(hs.controlPort ?? 443, "headscale control");
    const stunPorts = (hs.stunPorts ?? []).map((port) => validatePort(port, "headscale STUN"));
    if (platform === "ios" && stunPorts.length > 0) {
      throw new Error(
        "iOS outbound captures cannot attribute UDP STUN by hostname (macNetwork sets trustsLookups: false); disable STUN on the iOS Headscale fixture DERP map and omit --stun-port.",
      );
    }
    for (const derp of hs.derpEndpoints) {
      if (isTailscaleDomain(derp.host)) {
        throw new Error(`headscale DERP host cannot be a Tailscale domain: ${derp.host}`);
      }
      validatePort(derp.port, "headscale DERP");
    }
    if (hs.browserHost !== undefined && isTailscaleDomain(hs.browserHost)) {
      throw new Error(`headscale browserHost cannot be a Tailscale domain: ${hs.browserHost}`);
    }
    const hostEntries: AllowedHost[] = [
      ...controlPhases.map((phaseName): AllowedHost => ({
        phase: phaseName,
        name: hs.controlHost,
        transport: ["tcp"],
        ports: [controlPort],
        why: "Configured self-hosted Headscale control server.",
      })),
      ...hs.derpEndpoints.flatMap((derp): AllowedHost[] =>
        derpPhases.flatMap((phaseName): AllowedHost[] => [
          {
            phase: phaseName,
            name: derp.host,
            transport: ["tcp"],
            ports: [derp.port],
            why: "Configured self-hosted Headscale DERP TLS endpoint.",
          },
          ...(stunPorts.length > 0
            ? [
                {
                  phase: phaseName,
                  name: derp.host,
                  transport: ["udp"] as const,
                  ports: stunPorts,
                  why: "Configured self-hosted Headscale STUN endpoint.",
                },
              ]
            : []),
        ]),
      ),
    ];
    return { controlPort, hostEntries };
  };

  if (scenario === "headscale") {
    const hs = options.headscale;
    if (hs === undefined) {
      throw new Error("headscale scenario requires a fixture controlHost");
    }
    const { controlPort, hostEntries } = buildHeadscaleFixture(
      hs,
      ["headscale_firstrun", "headscale_mesh"],
      ["headscale_mesh"],
    );
    return {
      phases: [
        {
          phase: "launch",
          appTraffic: false,
          minSeconds: 30,
          minAppBytesIn: 0,
          forbiddenHosts: TAILSCALE_FORBIDDEN,
          steps: "Fresh install launched before Headscale configuration.",
          why: "Zero outbound traffic before opt-in.",
        },
        {
          phase: "headscale_firstrun",
          appTraffic: true,
          minSeconds: 15,
          minAppBytesIn: platform === "ios" ? 500 : 1_000,
          exchange: hs.controlHost,
          exchangePorts: [controlPort],
          forbiddenHosts: TAILSCALE_FORBIDDEN,
          steps: "Custom Headscale server configured and enrolled via pre-auth key or browser.",
          why: "Contacts only the fixture Headscale control server, zero tailscale.com traffic.",
        },
        {
          phase: "headscale_mesh",
          appTraffic: true,
          minSeconds: 20,
          minAppBytesIn: platform === "ios" ? 500 : 1_000,
          exchange: hs.controlHost,
          exchangePorts: [controlPort],
          forbiddenHosts: TAILSCALE_FORBIDDEN,
          steps: "Enrolled Headscale node active with fixture control and DERP endpoints.",
          why: "Contacts only fixture Headscale control and DERP endpoints, zero tailscale.com.",
        },
        {
          phase: "suspend",
          appTraffic: false,
          minSeconds: 20,
          minAppBytesIn: 0,
          forbiddenHosts: TAILSCALE_FORBIDDEN,
          steps: "Pre-enrolled Headscale app backgrounded (live process).",
          why: "Suspended enrolled Headscale node emits zero subsequent packets.",
        },
      ],
      hosts: hostEntries,
      browser:
        hs.browserHost === undefined
          ? []
          : [
              {
                phase: "headscale_firstrun",
                name: hs.browserHost,
                why: "Configured Headscale sign-in page.",
              },
            ],
      gateway: ["headscale_firstrun", "headscale_mesh"].map((phase) => ({
        phase,
        port: 5351,
        opcodes: [0, 1],
        why: "Standard local gateway NAT-PMP port mapping while tailnet is active.",
      })),
      reviewed: options.base?.reviewed ?? [],
    };
  }
  // suspend-disable: requires a fixture transport (LAN and/or pre-enrolled Headscale).
  // Public Tailscale either stays in `needs_login` (which noli-mesh-core intentionally leaves
  // running across Suspend) or contacts dynamic DERP/STUN relays after sign-in.
  const lanPeers = options.lan?.peers ?? [];
  const hs = options.headscale;
  if (lanPeers.length === 0 && hs === undefined) {
    throw new Error(
      "suspend-disable scenario requires a fixture transport (--peer and/or --control-host): public Tailscale either remains in needs_login (which noli-mesh-core leaves running across Suspend) or uses dynamic DERP/STUN endpoints.",
    );
  }
  if (hs?.browserHost !== undefined) {
    throw new Error(
      "suspend-disable scenario enrolls Headscale via pre-auth key and does not accept --browser-host",
    );
  }
  for (const peer of lanPeers) validateLanPeer(peer, "suspend-disable");
  const headscaleBuilt =
    hs === undefined
      ? null
      : buildHeadscaleFixture(hs, ["active", "disabling"], ["active", "disabling"]);
  const hasLan = lanPeers.length > 0;
  return {
    phases: [
      {
        phase: "active",
        appTraffic: true,
        minSeconds: 15,
        minAppBytesIn: platform === "ios" ? 500 : 1_000,
        ...(hasLan ? { mdns: true as const, allowedPeers: lanPeers } : { mdns: false }),
        ...(headscaleBuilt !== null
          ? { exchange: hs!.controlHost, exchangePorts: [headscaleBuilt.controlPort] }
          : {}),
        forbiddenHosts: TAILSCALE_FORBIDDEN,
        steps: "Enrolled/active fixture Mesh transport in foreground.",
        why: "Establishes active Mesh traffic before suspend and disable checks.",
      },
      {
        phase: "suspended",
        appTraffic: false,
        minSeconds: 20,
        minAppBytesIn: 0,
        mdns: false,
        forbiddenHosts: TAILSCALE_FORBIDDEN,
        steps: "App moved to background while remaining alive.",
        why: "Live backgrounded process emits zero Mesh or mDNS packets.",
      },
      {
        phase: "disabling",
        appTraffic: false,
        minSeconds: 2,
        minAppBytesIn: 0,
        ...(hasLan ? { mdns: "optional" as const, allowedPeers: lanPeers } : { mdns: false }),
        forbiddenHosts: TAILSCALE_FORBIDDEN,
        steps:
          "App returned to foreground and Mesh turned off before the disabled observation window.",
        why: "Separates legitimate foreground resume/disable teardown from both suspended and disabled silence windows.",
      },
      {
        phase: "disabled",
        appTraffic: false,
        minSeconds: 20,
        minAppBytesIn: 0,
        mdns: false,
        forbiddenHosts: TAILSCALE_FORBIDDEN,
        steps: "Mesh remains turned off in foreground.",
        why: "Disabled Mesh emits zero subsequent packets.",
      },
    ],
    hosts: headscaleBuilt?.hostEntries ?? [],
    browser: [],
    gateway:
      headscaleBuilt === null
        ? []
        : ["active", "disabling"].map((phase) => ({
            phase,
            port: 5351,
            opcodes: [0, 1],
            why: "Local gateway NAT-PMP while fixture Headscale transport is active or tearing down.",
          })),
    reviewed: options.base?.reviewed ?? [],
  };
}
