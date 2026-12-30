/**
 * Mesh Core's node status (`noli_mesh_status` in `noli_mesh.h`), with the
 * states and reset reasons the mobile C ABI documents. The field names are
 * the C ABI's, snake case.
 */
export const MESH_STATES = [
  "disabled",
  "starting",
  "needs_login",
  "needs_approval",
  "online",
  "suspended",
  "suspended_unrecognized",
  "error",
  "policy_requires_logs",
] as const;
export type MeshState = (typeof MESH_STATES)[number];

export const TAILSCALE_STATES = [
  "disabled",
  "starting",
  "needs_login",
  "needs_approval",
  "online",
  "suspended",
  "error",
  "policy_requires_logs",
] as const;
export type TailscaleState = (typeof TAILSCALE_STATES)[number];

export const LAN_STATES = [
  "disabled",
  "starting",
  "online",
  "suspended",
  "suspended_unrecognized",
  "error",
] as const;
export type LanState = (typeof LAN_STATES)[number];

export const PEER_TRANSPORTS = ["lan", "tailscale"] as const;
export type PeerTransport = (typeof PEER_TRANSPORTS)[number];

export type AuthUrlError =
  | "invalid_control_url"
  | "invalid_url"
  | "invalid_scheme"
  | "userinfo"
  | "origin_mismatch";

export interface TailscaleStatus {
  readonly enabled: boolean;
  readonly state: TailscaleState;
  /** Canonical empty string for official Tailscale or validated https:// Headscale origin. */
  readonly control_url: string;
  readonly tailnet?: string;
  readonly auth_url: string | null;
  /** Present when control_url or auth_url failed client validation (auth_url is nulled). */
  readonly auth_url_error?: AuthUrlError;
  readonly error: string | null;
}

export interface LanStatus {
  readonly enabled: boolean;
  readonly state: LanState;
  readonly port?: number;
  readonly pairing_window_until?: number;
  readonly error: string | null;
}

export const STATE_RESETS = [
  "protected_key_without_state",
  "protected_key_missing",
  "unprotected_state_discarded",
] as const;
export type StateReset = (typeof STATE_RESETS)[number];

/** A discovered peer (`noli_mesh_discover` / `noli_mesh_discover_lan`). Discovery is not trust. */
export interface MeshPeer {
  /** Tailnet node id, or empty string for LAN-only peers. */
  readonly peer_id: string;
  /** 64 lowercase hex: the SHA-256 of the machine's application key. */
  readonly instance_id: string;
  readonly name: string;
  readonly online: boolean;
  readonly paired: boolean;
  readonly transports?: readonly PeerTransport[];
}

/** A machine this phone has paired with (`servers`). */
export interface PairedServer {
  readonly instance_id: string;
  readonly peer_id: string;
  readonly name: string;
}

export const PAIRING_STATES = [
  "pending",
  "approved",
  "complete",
  "rejected",
  "expired",
  "error",
] as const;
export type PairingState = (typeof PAIRING_STATES)[number];

/** An outgoing comparison pairing (`noli_mesh_pair_start`, status `pairings`). */
export interface Pairing {
  /** 64 lowercase hex. */
  readonly request_id: string;
  readonly peer_id: string;
  readonly instance_id: string;
  readonly name: string;
  readonly direction: "outgoing";
  /** The comparison code both devices show. */
  readonly code: string;
  readonly state: PairingState;
  /** When the 120 s window ends, Unix milliseconds. */
  readonly expires_ms: number;
  readonly error: string | null;
}

export interface NodeStatus {
  readonly enabled: boolean;
  readonly state: MeshState;
  /** Validated https sign-in link for the approved Tailscale/Headscale origin, or null. */
  readonly auth_url: string | null;
  readonly error: string | null;
  /** This phone's own instance id. */
  readonly instance_id: string;
  readonly name: string;
  readonly peers: readonly MeshPeer[];
  readonly servers: readonly PairedServer[];
  /** Always empty on the controller-only node. */
  readonly controllers: readonly never[];
  readonly pairings: readonly Pairing[];
  /** Why a new identity replaced the stored one, until acknowledged. */
  readonly state_reset?: StateReset;
  readonly tailscale: TailscaleStatus;
  readonly lan: LanStatus;
}

/** One status snapshot; `seq` is a u64 kept as a decimal string. */
export interface StatusSnapshot {
  readonly seq: string;
  readonly status: NodeStatus;
}

const U64_MAX = (1n << 64n) - 1n;

/** Accepts a canonical decimal u64 (no sign, no leading zeros) and returns it. */
export function parseU64(text: unknown, what: string): string {
  if (typeof text !== "string" || !/^(0|[1-9][0-9]{0,19})$/.test(text) || BigInt(text) > U64_MAX) {
    throw new TypeError(`${what} must be a decimal u64 string, got ${JSON.stringify(text)}.`);
  }
  return text;
}

/** Orders two decimal u64 strings without converting them to IEEE-754 numbers. */
export function compareU64(left: string, right: string): number {
  const a = BigInt(left);
  const b = BigInt(right);
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The canonical Tailscale sign-in origins the C ABI documents for `auth_url`. */
const DEFAULT_AUTH_ORIGINS: Readonly<Record<string, true>> = {
  "https://login.tailscale.com": true,
  "https://controlplane.tailscale.com": true,
};

const DEFAULT_CONTROL_HOST = "controlplane.tailscale.com";

export type AuthUrlValidation =
  | { readonly ok: true; readonly url: string }
  | {
      readonly ok: false;
      readonly reason: "invalid_url" | "invalid_scheme" | "userinfo" | "origin_mismatch";
    };

function parseCanonicalIpv4(host: string): readonly [number, number, number, number] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(part)) return null;
    const value = Number(part);
    if (value < 0 || value > 255) return null;
    octets.push(value);
  }
  return [octets[0]!, octets[1]!, octets[2]!, octets[3]!];
}

function isBlockedIpv4(octets: readonly [number, number, number, number]): boolean {
  const [a, b, c, d] = octets;
  if (a === 0) return true; // 0.0.0.0/8 unspecified
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 Tailscale CGNAT
  if (a >= 224 && a <= 239) return true; // 224.0.0.0/4 multicast
  if (a === 255 && b === 255 && c === 255 && d === 255) return true; // broadcast
  return false;
}

function parseIpv6Side(part: string): number[] | null {
  if (part === "") return [];
  const pieces = part.split(":");
  const words: number[] = [];
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i]!;
    if (piece.includes(".")) {
      // Embedded IPv4 is only valid as the final two 16-bit words.
      if (i !== pieces.length - 1) return null;
      const ipv4 = parseCanonicalIpv4(piece);
      if (ipv4 === null) return null;
      words.push((ipv4[0] << 8) | ipv4[1], (ipv4[2] << 8) | ipv4[3]);
      continue;
    }
    if (!/^[0-9a-fA-F]{1,4}$/.test(piece)) return null;
    words.push(Number.parseInt(piece, 16));
  }
  return words;
}

function parseIpv6Words(inner: string): readonly number[] | null {
  if (inner === "" || inner.includes("%")) return null;
  const doubleColon = inner.indexOf("::");
  if (doubleColon !== -1) {
    if (inner.indexOf("::", doubleColon + 2) !== -1) return null;
    const left = parseIpv6Side(inner.slice(0, doubleColon));
    const right = parseIpv6Side(inner.slice(doubleColon + 2));
    if (left === null || right === null) return null;
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    return [...left, ...Array<number>(missing).fill(0), ...right];
  }
  const words = parseIpv6Side(inner);
  return words !== null && words.length === 8 ? words : null;
}

function isBlockedIpv6(w: readonly number[]): boolean {
  const [w0 = 0, w1 = 0, w2 = 0, w3 = 0, w4 = 0, w5 = 0] = w;
  if (w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0 && w5 === 0) return true; // ::/96 (covers ::, ::1, IPv4-compatible)
  if ((w0 & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((w0 & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0 && w5 === 0xffff) return true; // ::ffff:0:0/96 IPv4-mapped
  if (w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0xffff && w5 === 0) return true; // ::ffff:0:0:0/96 IPv4-translated
  if (w0 === 0x0064 && w1 === 0xff9b && w2 === 0 && w3 === 0 && w4 === 0 && w5 === 0) return true; // 64:ff9b::/96 NAT64
  if (w0 === 0x0064 && w1 === 0xff9b && w2 === 0x0001) return true; // 64:ff9b:1::/48 local NAT64
  if (w0 === 0xfd7a && w1 === 0x115c && w2 === 0xa1e0) return true; // fd7a:115c:a1e0::/48 Tailscale IPv6
  return false;
}

function formatIpv6Words(words: readonly number[]): string {
  // RFC 5952 canonical lowercase representation matching Go netip.Addr.String().
  let bestStart = -1;
  let bestLen = 0;
  let curStart = -1;
  for (let i = 0; i <= words.length; i++) {
    if (i < words.length && words[i] === 0) {
      if (curStart === -1) curStart = i;
    } else if (curStart !== -1) {
      const len = i - curStart;
      if (len >= 2 && len > bestLen) {
        bestStart = curStart;
        bestLen = len;
      }
      curStart = -1;
    }
  }
  const hex = words.map((word) => word.toString(16));
  if (bestStart === -1) return hex.join(":");
  const left = hex.slice(0, bestStart).join(":");
  const right = hex.slice(bestStart + bestLen).join(":");
  return `${left}::${right}`;
}

/**
 * Validates and canonicalizes a Headscale/Tailscale control server URL without relying on
 * platform-specific URL repair. Matches `noli-mesh-core`'s Go `normalizeControlURL`:
 * - `""` or default `https://controlplane.tailscale.com[:443][/]` -> `""`.
 * - Otherwise `https://<canonical-host>[:<non-443-port>]` with no userinfo, path, query, or fragment.
 */
export function normalizeControlUrl(raw: string): string {
  const trimmed = raw.replace(/^ +| +$/g, "");
  if (trimmed === "") return "";
  if (trimmed.length > 512) {
    throw new TypeError("Control server URL is too long.");
  }
  if (/[^\x21-\x7e]/.test(trimmed) || trimmed.includes("\\")) {
    throw new TypeError("Control server URL contains invalid characters.");
  }
  if (!/^https:\/\//i.test(trimmed)) {
    throw new TypeError("Control server URL must use https://.");
  }
  const afterScheme = trimmed.slice(8);
  if (afterScheme.includes("?") || afterScheme.includes("#")) {
    throw new TypeError("Control server URL must not include a query or fragment.");
  }
  const slash = afterScheme.indexOf("/");
  const authority = slash === -1 ? afterScheme : afterScheme.slice(0, slash);
  const path = slash === -1 ? "" : afterScheme.slice(slash);
  if (path !== "" && path !== "/") {
    throw new TypeError("Control server URL must not include a path.");
  }
  if (authority === "" || authority.includes("@")) {
    throw new TypeError("Control server URL must not include credentials.");
  }

  let rawHost: string;
  let rawPort: string | null = null;
  if (authority.startsWith("[")) {
    const close = authority.indexOf("]");
    if (close <= 1) throw new TypeError("Control server URL has an invalid IPv6 host.");
    rawHost = authority.slice(0, close + 1);
    const rest = authority.slice(close + 1);
    if (rest !== "") {
      if (!rest.startsWith(":")) throw new TypeError("Control server URL has an invalid port.");
      rawPort = rest.slice(1);
    }
  } else {
    const colon = authority.indexOf(":");
    if (colon !== -1) {
      if (authority.indexOf(":", colon + 1) !== -1) {
        throw new TypeError("Control server URL has an invalid host.");
      }
      rawHost = authority.slice(0, colon);
      rawPort = authority.slice(colon + 1);
    } else {
      rawHost = authority;
    }
  }

  let canonicalPort: number | null = null;
  if (rawPort !== null) {
    if (!/^[1-9][0-9]{0,4}$/.test(rawPort)) {
      throw new TypeError("Control server URL has an invalid port.");
    }
    const portNum = Number(rawPort);
    if (portNum < 1 || portNum > 65535) {
      throw new TypeError("Control server URL port is out of range.");
    }
    canonicalPort = portNum === 443 ? null : portNum;
  }

  if (rawHost === "" || rawHost.endsWith(".") || rawHost.includes("%")) {
    throw new TypeError("Control server URL has an invalid host.");
  }

  let canonicalHost: string;
  if (rawHost.startsWith("[")) {
    const words = parseIpv6Words(rawHost.slice(1, -1));
    if (words === null || isBlockedIpv6(words)) {
      throw new TypeError("Control server URL IPv6 address is not allowed.");
    }
    canonicalHost = `[${formatIpv6Words(words)}]`;
  } else {
    const lower = rawHost.toLowerCase();
    const labels = lower.split(".");
    if (labels.some((label) => label === "")) {
      throw new TypeError("Control server URL has an invalid host.");
    }
    const allNumericLike = labels.every((label) => /^(0x[0-9a-f]+|[0-9]+)$/.test(label));
    if (allNumericLike) {
      const ipv4 = parseCanonicalIpv4(lower);
      if (ipv4 === null || isBlockedIpv4(ipv4)) {
        throw new TypeError("Control server URL IPv4 address is not allowed.");
      }
      canonicalHost = ipv4.join(".");
    } else {
      if (lower.length > 253) {
        throw new TypeError("Control server URL hostname is too long.");
      }
      const tld = labels[labels.length - 1]!;
      if (/^[0-9]+$/.test(tld) || /^0x[0-9a-f]+$/.test(tld)) {
        throw new TypeError("Control server URL has an invalid host.");
      }
      for (const label of labels) {
        if (label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) {
          throw new TypeError("Control server URL has an invalid hostname.");
        }
      }
      if (lower === "localhost" || lower.endsWith(".localhost")) {
        throw new TypeError("Control server URL cannot target localhost.");
      }
      canonicalHost = lower;
    }
  }

  if (canonicalHost === DEFAULT_CONTROL_HOST && canonicalPort === null) {
    return "";
  }
  return canonicalPort === null
    ? `https://${canonicalHost}`
    : `https://${canonicalHost}:${canonicalPort}`;
}

/**
 * Validates an interactive browser sign-in URL against either the default Tailscale origins
 * (`normalizedControlUrl === ""`) or an already-normalized custom control server origin.
 * Returns the canonical parsed `url.href` on success.
 */
export function validateAuthUrl(raw: string, normalizedControlUrl: string): AuthUrlValidation {
  if (raw === "" || /[\x00-\x20\x7f]/.test(raw)) {
    return { ok: false, reason: "invalid_url" };
  }
  if (!/^https:\/\//i.test(raw)) {
    return /^[a-z][a-z0-9+.-]*:/i.test(raw)
      ? { ok: false, reason: "invalid_scheme" }
      : { ok: false, reason: "invalid_url" };
  }
  const afterScheme = raw.slice(8);
  const authorityEnd = afterScheme.search(/[/?#]/);
  const authority = authorityEnd === -1 ? afterScheme : afterScheme.slice(0, authorityEnd);
  if (authority === "" || authority.includes("\\")) {
    return { ok: false, reason: "invalid_url" };
  }
  if (authority.includes("@")) {
    return { ok: false, reason: "userinfo" };
  }
  const hostPart = authority.startsWith("[")
    ? authority.slice(0, authority.indexOf("]") + 1)
    : (authority.split(":")[0] ?? "");
  if (hostPart === "" || hostPart.endsWith(".")) {
    return { ok: false, reason: "invalid_url" };
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "invalid_url" };
  }
  if (url.protocol !== "https:") {
    return { ok: false, reason: "invalid_scheme" };
  }
  if (url.username !== "" || url.password !== "") {
    return { ok: false, reason: "userinfo" };
  }
  const allowed =
    normalizedControlUrl === ""
      ? DEFAULT_AUTH_ORIGINS[url.origin] === true
      : url.origin === normalizedControlUrl;
  if (!allowed) {
    return { ok: false, reason: "origin_mismatch" };
  }
  return { ok: true, url: url.href };
}

function fail(message: string): never {
  throw new TypeError(`Mesh status: ${message}`);
}

function record(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail(`${what} is not an object`);
  }
  return value as Record<string, unknown>;
}

function text(object: Record<string, unknown>, key: string, what: string): string {
  const value = object[key];
  if (typeof value !== "string") fail(`${what}.${key} is not a string`);
  return value;
}

function optionalText(object: Record<string, unknown>, key: string, what: string) {
  const value = object[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") fail(`${what}.${key} is not a string or null`);
  return value;
}

function flag(object: Record<string, unknown>, key: string, what: string): boolean {
  const value = object[key];
  if (typeof value !== "boolean") fail(`${what}.${key} is not a boolean`);
  return value;
}

function list<T>(
  object: Record<string, unknown>,
  key: string,
  item: (value: unknown, what: string) => T,
): T[] {
  const value = object[key];
  if (!Array.isArray(value)) fail(`${key} is not an array`);
  return value.map((entry, index) => item(entry, `${key}[${index}]`));
}

function oneOf<T extends string>(value: string, allowed: readonly T[], what: string): T {
  if (!(allowed as readonly string[]).includes(value)) fail(`${what} is ${JSON.stringify(value)}`);
  return value as T;
}

function optionalNumber(object: Record<string, unknown>, key: string, what: string) {
  const value = object[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    fail(`${what}.${key} is not a non-negative safe integer`);
  }
  return value;
}

function optionalStringField(object: Record<string, unknown>, key: string, what: string) {
  const value = object[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") fail(`${what}.${key} is not a string`);
  return value;
}

function peerTransports(
  object: Record<string, unknown>,
  what: string,
): readonly PeerTransport[] | undefined {
  const value = object.transports;
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) fail(`${what}.transports is not an array`);
  return value.map((entry, index) => {
    if (typeof entry !== "string") fail(`${what}.transports[${index}] is not a string`);
    return oneOf(entry, PEER_TRANSPORTS, `${what}.transports[${index}]`);
  });
}

function peer(value: unknown, what: string): MeshPeer {
  const object = record(value, what);
  const transports = peerTransports(object, what);
  return {
    peer_id: text(object, "peer_id", what),
    instance_id: text(object, "instance_id", what),
    name: text(object, "name", what),
    online: flag(object, "online", what),
    paired: flag(object, "paired", what),
    ...(transports === undefined ? {} : { transports }),
  };
}

function tailscaleStatus(
  object: Record<string, unknown>,
  topLevelAuthUrl: string | null,
): { readonly tailscale: TailscaleStatus; readonly topAuthUrl: string | null } {
  const rawControl = optionalStringField(object, "control_url", "status.tailscale") ?? "";
  let normalizedControl = "";
  let controlValid = true;
  try {
    normalizedControl = normalizeControlUrl(rawControl);
  } catch {
    controlValid = false;
  }

  const rawTsAuth = optionalText(object, "auth_url", "status.tailscale");
  let tsAuthUrl: string | null = null;
  let topAuthUrl: string | null = null;
  let authUrlError: AuthUrlError | undefined;

  if (!controlValid) {
    authUrlError = "invalid_control_url";
  } else {
    if (rawTsAuth !== null) {
      const checked = validateAuthUrl(rawTsAuth, normalizedControl);
      if (checked.ok) {
        tsAuthUrl = checked.url;
      } else {
        authUrlError = checked.reason;
      }
    }
    if (topLevelAuthUrl !== null) {
      const checked = validateAuthUrl(topLevelAuthUrl, normalizedControl);
      if (checked.ok) {
        topAuthUrl = checked.url;
      } else if (authUrlError === undefined) {
        authUrlError = checked.reason;
      }
    }
  }

  const tailnet = optionalStringField(object, "tailnet", "status.tailscale");
  return {
    topAuthUrl,
    tailscale: {
      enabled: flag(object, "enabled", "status.tailscale"),
      state: oneOf(
        text(object, "state", "status.tailscale"),
        TAILSCALE_STATES,
        "status.tailscale.state",
      ),
      control_url: controlValid ? normalizedControl : rawControl,
      ...(tailnet === undefined || tailnet === "" ? {} : { tailnet }),
      auth_url: tsAuthUrl,
      ...(authUrlError === undefined ? {} : { auth_url_error: authUrlError }),
      error: optionalText(object, "error", "status.tailscale"),
    },
  };
}

function lanStatus(object: Record<string, unknown>): LanStatus {
  const port = optionalNumber(object, "port", "status.lan");
  const pairingWindowUntil = optionalNumber(object, "pairing_window_until", "status.lan");
  return {
    enabled: flag(object, "enabled", "status.lan"),
    state: oneOf(text(object, "state", "status.lan"), LAN_STATES, "status.lan.state"),
    ...(port === undefined || port === 0 ? {} : { port }),
    ...(pairingWindowUntil === undefined || pairingWindowUntil === 0
      ? {}
      : { pairing_window_until: pairingWindowUntil }),
    error: optionalText(object, "error", "status.lan"),
  };
}

function server(value: unknown, what: string): PairedServer {
  const object = record(value, what);
  return {
    instance_id: text(object, "instance_id", what),
    peer_id: text(object, "peer_id", what),
    name: text(object, "name", what),
  };
}

function pairing(value: unknown, what: string): Pairing {
  const object = record(value, what);
  const expires = object.expires_ms;
  if (typeof expires !== "number" || !Number.isSafeInteger(expires)) {
    fail(`${what}.expires_ms is not a safe integer`);
  }
  return {
    request_id: text(object, "request_id", what),
    peer_id: text(object, "peer_id", what),
    instance_id: text(object, "instance_id", what),
    name: text(object, "name", what),
    direction: oneOf(text(object, "direction", what), ["outgoing"] as const, `${what}.direction`),
    code: text(object, "code", what),
    state: oneOf(text(object, "state", what), PAIRING_STATES, `${what}.state`),
    expires_ms: expires,
    error: optionalText(object, "error", what),
  };
}

function controller(_value: unknown, what: string): never {
  // The controller-only core always reports []; an entry means the library
  // is not the controller-only build.
  fail(`${what}: a controller-only node reported an incoming controller`);
}

/** Parses and validates the status JSON the native module delivers. */
export function parseStatus(json: string): NodeStatus {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    fail("not JSON");
  }
  const object = record(parsed, "status");
  const reset = object.state_reset;
  const rawTopAuthUrl = optionalText(object, "auth_url", "status");
  const parsedTailscale = tailscaleStatus(
    record(object.tailscale, "status.tailscale"),
    rawTopAuthUrl,
  );
  const parsedLan = lanStatus(record(object.lan, "status.lan"));
  const status: NodeStatus = {
    enabled: flag(object, "enabled", "status"),
    state: oneOf(text(object, "state", "status"), MESH_STATES, "status.state"),
    auth_url: parsedTailscale.topAuthUrl,
    error: optionalText(object, "error", "status"),
    instance_id: text(object, "instance_id", "status"),
    name: text(object, "name", "status"),
    peers: list(object, "peers", peer),
    servers: list(object, "servers", server),
    controllers: list(object, "controllers", controller),
    pairings: list(object, "pairings", pairing),
    tailscale: parsedTailscale.tailscale,
    lan: parsedLan,
    ...(reset === undefined || reset === null
      ? {}
      : {
          state_reset: oneOf(
            typeof reset === "string" ? reset : fail("status.state_reset is not a string"),
            STATE_RESETS,
            "status.state_reset",
          ),
        }),
  };
  return status;
}
