import { describe, expect, it, vi } from "vitest";
import { Auth, TOKEN_MS, mapTokenError, METADATA_SCOPES, missingSdkScopes, needsRefresh, refreshToken, SCOPES } from "./auth";
import { authorizeUrl, parseCallback } from "./oauth";
import type { Token, TokenKind, TokenStorage } from "./types";

/** In-memory TokenStorage, as both platforms' stores behave. */
function memoryStore(): TokenStorage {
  const m = new Map<TokenKind, Token>();
  return {
    load: (k) => m.get(k) ?? null,
    save: (k, t) => void m.set(k, t),
    clear: (k) => (k ? void m.delete(k) : m.clear()),
  };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe("urls and scopes", () => {
  it("builds the authorize url", () => {
    const u = new URL(authorizeUrl("cid", "http://127.0.0.1:8989/callback", ["a", "b"], "chal", "xyz"));
    expect(u.origin + u.pathname).toBe("https://accounts.spotify.com/authorize");
    const q = u.searchParams;
    expect([q.get("client_id"), q.get("response_type"), q.get("code_challenge_method")]).toEqual(["cid", "code", "S256"]);
    expect([q.get("redirect_uri"), q.get("scope"), q.get("state"), q.get("code_challenge")]).toEqual([
      "http://127.0.0.1:8989/callback",
      "a b",
      "xyz",
      "chal",
    ]);
  });
  it("includes the SDK scopes", () => {
    for (const s of ["streaming", "user-read-email", "user-read-private"]) expect(SCOPES).toContain(s);
    expect(METADATA_SCOPES).toContain("app-remote-control");
  });
  it("lists missing SDK scopes", () => {
    const t: Token = { access: "a", refresh: "r", expiresAt: 0, scopes: ["streaming", "user-read-private"] };
    expect(missingSdkScopes(t)).toEqual(["user-read-email"]);
  });
});

describe("parseCallback", () => {
  it("returns the code", () => expect(parseCallback("/callback?code=C1&state=xyz", "xyz")).toBe("C1"));
  it("reports denial", () => {
    expect(() => parseCallback("/callback?error=access_denied&state=xyz", "xyz")).toThrow(
      "Spotify sign-in was cancelled (access_denied).",
    );
  });
  it("rejects a state mismatch", () => {
    expect(() => parseCallback("/callback?code=C1&state=bad", "xyz")).toThrow(
      "The sign-in response did not match this request. Try again.",
    );
  });
});

describe("token endpoint", () => {
  it("maps invalid_grant to revoked", () => {
    const e = mapTokenError(400, '{"error":"invalid_grant"}');
    expect(e.code).toBe("revoked");
    expect(e.message).toBe("Your Spotify library access expired. Connect your library again.");
  });
  it("maps other failures to http without echoing the body", () => {
    const e = mapTokenError(500, "boom");
    expect(e.code).toBe("http");
    expect(e.message).not.toContain("boom");
  });
  it("keeps the old refresh token when none is returned", async () => {
    const f = vi.fn(async () => json(200, { access_token: "A", expires_in: 3600 }));
    const t = await refreshToken("cid", "OLD", ["x"], f as never, 1000);
    expect(t).toEqual({ access: "A", refresh: "OLD", expiresAt: 4600, scopes: ["x"] });
  });
  it("fails without any refresh token", async () => {
    const f = async () => json(200, { access_token: "A", expires_in: 3600 });
    await expect(refreshToken("cid", "", [], f as never, 0)).rejects.toMatchObject({ code: "no-refresh-token" });
  });
  it("refreshes 60 s before expiry", () => {
    const t: Token = { access: "a", refresh: "r", expiresAt: 1000, scopes: [] };
    expect(needsRefresh(t, 941)).toBe(true);
    expect(needsRefresh(t, 900)).toBe(false);
  });
});

describe("Auth", () => {
  const old: Token = { access: "OLD", refresh: "R", expiresAt: 1000, scopes: ["s"] };
  function setup(fetchImpl: () => Promise<Response>) {
    const store = memoryStore();
    store.save("webapi", old);
    const f = vi.fn(fetchImpl);
    const auth = new Auth(store, () => "cid", f as never, () => 2000);
    return { store, f, auth };
  }

  it("returns a fresh token without a request", async () => {
    const { auth, f, store } = setup(async () => json(200, {}));
    store.save("webapi", { ...old, expiresAt: 5000 });
    expect(await auth.accessToken("webapi")).toBe("OLD");
    expect(f).not.toHaveBeenCalled();
  });

  it("concurrent callers share one refresh", async () => {
    const { auth, f, store } = setup(async () => json(200, { access_token: "NEW", expires_in: 3600 }));
    const all = await Promise.all([auth.accessToken("webapi"), auth.accessToken("webapi"), auth.accessToken("webapi")]);
    expect(all).toEqual(["NEW", "NEW", "NEW"]);
    expect(f).toHaveBeenCalledTimes(1);
    expect(store.load("webapi")).toEqual({ access: "NEW", refresh: "R", expiresAt: 5600, scopes: ["s"] });
  });

  it("a refresh that never answers ends, and the next caller starts a new one", async () => {
    const limits = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const c = new AbortController();
      setTimeout(() => c.abort(new DOMException("timed out", "TimeoutError")), ms / 1000);
      return c.signal;
    });
    const store = memoryStore();
    store.save("webapi", { access: "old", refresh: "r", expiresAt: 0, scopes: [] });
    let asked = 0;
    const f = ((_url: string, init: RequestInit) =>
      ++asked === 1
        ? new Promise((_ok, fail) => init.signal!.addEventListener("abort", () => fail(init.signal!.reason)))
        : Promise.resolve(json(200, { access_token: "new", refresh_token: "r2", expires_in: 3600 }))) as unknown as typeof fetch;
    const auth = new Auth(store, () => "cid", f);
    await expect(auth.accessToken("webapi")).rejects.toMatchObject({ code: "http" });
    expect(await auth.accessToken("webapi")).toBe("new");
    expect(limits).toHaveBeenCalledWith(TOKEN_MS);
    expect(TOKEN_MS).toBe(30_000);
    limits.mockRestore();
  });
  it("refresh failure revokes once", async () => {
    const { auth, store } = setup(async () => json(400, { error: "invalid_grant" }));
    const cb = vi.fn();
    auth.onRevoked(cb);
    const results = await Promise.allSettled([auth.accessToken("webapi"), auth.accessToken("webapi")]);
    expect(results.every((r) => r.status === "rejected")).toBe(true);
    await expect(auth.accessToken("webapi")).rejects.toThrow("Not signed in.");
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith("webapi");
    expect(store.load("webapi")).toBeNull();
  });

  it("a transient failure keeps the token and does not revoke", async () => {
    const { auth, store } = setup(async () => json(503, {}));
    const cb = vi.fn();
    auth.onRevoked(cb);
    await expect(auth.accessToken("webapi")).rejects.toMatchObject({ code: "http" });
    expect(cb).not.toHaveBeenCalled();
    expect(store.load("webapi")).toEqual(old);
  });
});
