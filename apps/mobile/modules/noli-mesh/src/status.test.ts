import { describe, expect, it } from "vite-plus/test";

import controlUrlVectors from "./control-url-vectors.json";
import { compareU64, normalizeControlUrl, parseStatus, parseU64, validateAuthUrl } from "./status";

const BASE = {
  enabled: true,
  state: "needs_login",
  auth_url: "https://login.tailscale.com/a/0123456789ab",
  error: null,
  instance_id: "a".repeat(64),
  name: "Noli",
  peers: [
    {
      peer_id: "n1",
      instance_id: "b".repeat(64),
      name: "studio",
      online: true,
      paired: true,
      transports: ["lan", "tailscale"],
    },
  ],
  servers: [{ instance_id: "b".repeat(64), peer_id: "n1", name: "studio" }],
  controllers: [],
  pairings: [
    {
      request_id: "c".repeat(64),
      peer_id: "n1",
      instance_id: "b".repeat(64),
      name: "studio",
      direction: "outgoing",
      code: "123-456",
      state: "pending",
      expires_ms: 1_800_000_000_000,
      error: null,
    },
  ],
  context_api: 0,
  tailscale: {
    enabled: true,
    state: "needs_login",
    control_url: "",
    auth_url: "https://login.tailscale.com/a/0123456789ab",
    error: null,
  },
  lan: {
    enabled: false,
    state: "disabled",
    error: null,
  },
};

const json = (overrides: Record<string, unknown>) => JSON.stringify({ ...BASE, ...overrides });

describe("parseStatus", () => {
  it("accepts the C ABI 3 status document including LAN-only peers and transport sub-objects", () => {
    const status = parseStatus(json({}));
    expect(status.state).toBe("needs_login");
    expect(status.auth_url).toBe(BASE.auth_url);
    expect(status.tailscale.state).toBe("needs_login");
    expect(status.tailscale.auth_url).toBe(BASE.auth_url);
    expect(status.tailscale.auth_url_error).toBeUndefined();
    expect(status.lan.enabled).toBe(false);
    expect(status.lan.state).toBe("disabled");
    expect(status.peers[0]?.transports).toEqual(["lan", "tailscale"]);
    expect(status.servers[0]?.name).toBe("studio");
    expect(status.pairings[0]?.code).toBe("123-456");
    expect(status.state_reset).toBeUndefined();

    const lanOnly = parseStatus(
      json({
        state: "online",
        auth_url: null,
        peers: [
          {
            peer_id: "",
            instance_id: "d".repeat(64),
            name: "mac-mini",
            online: true,
            paired: false,
            transports: ["lan"],
          },
        ],
        servers: [{ instance_id: "d".repeat(64), peer_id: "", name: "mac-mini" }],
        tailscale: {
          enabled: false,
          state: "disabled",
          control_url: "",
          auth_url: null,
          error: null,
        },
        lan: {
          enabled: true,
          state: "online",
          port: 7443,
          error: null,
        },
      }),
    );
    expect(lanOnly.peers[0]?.peer_id).toBe("");
    expect(lanOnly.peers[0]?.transports).toEqual(["lan"]);
    expect(lanOnly.lan.state).toBe("online");
    expect(lanOnly.lan.port).toBe(7443);
    expect(parseStatus(json({ state: "suspended_unrecognized" })).state).toBe(
      "suspended_unrecognized",
    );
  });

  it("keeps a state reset reason and drops nothing it knows", () => {
    expect(parseStatus(json({ state_reset: "protected_key_missing" })).state_reset).toBe(
      "protected_key_missing",
    );
  });

  it("refuses states and reset reasons the ABI does not define", () => {
    expect(() => parseStatus(json({ state: "running" }))).toThrow(/status.state/);
    expect(() => parseStatus(json({ state_reset: "wiped" }))).toThrow(/state_reset/);
  });

  it("validates sign-in links against Tailscale or Headscale origin without stalling live LAN", () => {
    const withAuth = (auth_url: string, control_url = "") =>
      parseStatus(
        json({
          auth_url,
          tailscale: {
            enabled: true,
            state: "needs_login",
            control_url,
            auth_url,
            error: null,
          },
          lan: { enabled: true, state: "online", error: null },
        }),
      );

    expect(withAuth("https://controlplane.tailscale.com/a/x").auth_url).toBe(
      "https://controlplane.tailscale.com/a/x",
    );
    expect(withAuth("https://login.tailscale.com:443/a/x?login_hint=a@b.com").auth_url).toBe(
      "https://login.tailscale.com/a/x?login_hint=a@b.com",
    );
    expect(
      withAuth(
        "https://headscale.example.com:8443/register/nodekey?login_hint=a@b.com",
        "https://headscale.example.com:8443",
      ).tailscale.auth_url,
    ).toBe("https://headscale.example.com:8443/register/nodekey?login_hint=a@b.com");

    // Bad auth_url or malformed control_url nulls auth_url and surfaces auth_url_error
    // instead of throwing and freezing the status stream while LAN is online.
    for (const [bad, reason] of [
      ["http://login.tailscale.com/a/x", "invalid_scheme"],
      ["https://login.tailscale.com:8443/a/x", "origin_mismatch"],
      ["https://user:pass@login.tailscale.com/a", "userinfo"],
      ["https://@login.tailscale.com/a", "userinfo"],
      ["https://login.tailscale.com./a", "invalid_url"],
      ["https://login.tailscale.com.evil.example/a", "origin_mismatch"],
      ["javascript:alert(1)", "invalid_scheme"],
    ] as const) {
      const parsed = withAuth(bad);
      expect(parsed.auth_url, bad).toBeNull();
      expect(parsed.tailscale.auth_url, bad).toBeNull();
      expect(parsed.tailscale.auth_url_error, bad).toBe(reason);
      expect(parsed.lan.state, bad).toBe("online");
    }

    const badControl = withAuth("https://evil.example.com/register/x", "http://127.0.0.1:8080");
    expect(badControl.auth_url).toBeNull();
    expect(badControl.tailscale.auth_url).toBeNull();
    expect(badControl.tailscale.auth_url_error).toBe("invalid_control_url");
    expect(badControl.lan.state).toBe("online");
  });

  it("treats an incoming controller as a broken controller-only boundary", () => {
    expect(() =>
      parseStatus(json({ controllers: [{ controller_id: "x", name: "y", created_ms: 1 }] })),
    ).toThrow(/controller-only/);
  });

  it("rejects malformed documents instead of guessing", () => {
    expect(() => parseStatus("not json")).toThrow(/not JSON/);
    expect(() => parseStatus(json({ peers: {} }))).toThrow(/peers/);
    expect(() => parseStatus(json({ enabled: "yes" }))).toThrow(/enabled/);
  });
});

describe("u64 strings", () => {
  const big = "18446744073709551615"; // 2^64 - 1
  const aboveDouble = "9007199254740993"; // 2^53 + 1: not representable as a double

  it("round-trip exactly beyond 2^53", () => {
    expect(parseU64(aboveDouble, "seq")).toBe(aboveDouble);
    expect(parseU64(big, "seq")).toBe(big);
    expect(Number(aboveDouble).toString()).not.toBe(aboveDouble); // the loss a number would cause
  });

  it("compare without IEEE-754 rounding", () => {
    expect(compareU64("9007199254740993", "9007199254740992")).toBe(1);
    expect(compareU64(big, big)).toBe(0);
    expect(compareU64("1", "10")).toBe(-1);
  });

  it("refuse non-canonical or out-of-range values", () => {
    for (const bad of ["", "-1", "01", "1.0", "18446744073709551616", 5, null]) {
      expect(() => parseU64(bad, "seq")).toThrow(TypeError);
    }
  });
});

describe("normalizeControlUrl", () => {
  it("normalizes every valid shared vector identically to Go normalizeControlURL", () => {
    for (const vector of controlUrlVectors.valid) {
      expect(normalizeControlUrl(vector.input), vector.input).toBe(vector.expected);
    }
  });

  it("rejects every invalid shared vector", () => {
    for (const vector of controlUrlVectors.invalid) {
      expect(() => normalizeControlUrl(vector.input), `${vector.reason}: ${vector.input}`).toThrow(
        TypeError,
      );
    }
  });
});

describe("validateAuthUrl", () => {
  it("accepts default Tailscale origins, strips :443, and preserves @ in query parameters", () => {
    expect(
      validateAuthUrl("https://login.tailscale.com:443/a/123?login_hint=user@example.com", ""),
    ).toEqual({
      ok: true,
      url: "https://login.tailscale.com/a/123?login_hint=user@example.com",
    });
    expect(validateAuthUrl("https://controlplane.tailscale.com/register/abc", "")).toEqual({
      ok: true,
      url: "https://controlplane.tailscale.com/register/abc",
    });
  });

  it("pins custom Headscale sign-in URLs strictly to the approved control origin", () => {
    const control = normalizeControlUrl("https://HeadScale.Example.COM:8443/");
    expect(control).toBe("https://headscale.example.com:8443");
    expect(
      validateAuthUrl(
        "https://headscale.example.com:8443/register/nodekey?login_hint=dev@example.com",
        control,
      ),
    ).toEqual({
      ok: true,
      url: "https://headscale.example.com:8443/register/nodekey?login_hint=dev@example.com",
    });
    expect(validateAuthUrl("https://headscale.example.com/register/nodekey", control)).toEqual({
      ok: false,
      reason: "origin_mismatch",
    });
    expect(validateAuthUrl("https://login.tailscale.com/a/123", control)).toEqual({
      ok: false,
      reason: "origin_mismatch",
    });
    expect(
      validateAuthUrl("https://@headscale.example.com:8443/register/nodekey", control),
    ).toEqual({
      ok: false,
      reason: "userinfo",
    });
    expect(validateAuthUrl("http://headscale.example.com:8443/register/nodekey", control)).toEqual({
      ok: false,
      reason: "invalid_scheme",
    });
  });
});
