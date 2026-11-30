import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Auth, mapTokenError, METADATA_SCOPES, missingSdkScopes, needsRefresh, refreshToken, SCOPES, signIn } from "./auth";
import { authorizeUrl, newPkce, OAuthError, parseCallback, pkceFromVerifier, waitForCode } from "./oauth";
import { type Cipher, TokenStore } from "./tokens";
import type { Token } from "./types";

const plain: Cipher = { isAvailable: () => true, encrypt: (s) => Buffer.from(s), decrypt: (b) => b.toString() };
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ls-auth-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function freePort(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const p = (s.address() as { port: number }).port;
  await new Promise((r) => s.close(r));
  return p;
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe("pkce and urls", () => {
  it("matches the RFC 7636 vector", () => {
    expect(pkceFromVerifier("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk").challenge).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });
  it("makes a 64 character url-safe verifier", () => {
    const p = newPkce();
    expect(p.verifier).toMatch(/^[A-Za-z0-9_-]{64}$/);
  });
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

describe("waitForCode", () => {
  it("reports a busy port", async () => {
    const busy = createServer();
    await new Promise<void>((r) => busy.listen(0, "127.0.0.1", r));
    const port = (busy.address() as { port: number }).port;
    const err = await waitForCode({ port, path: "/callback", state: "s", timeoutMs: 1000, cancel: new AbortController().signal }).catch(
      (e) => e,
    );
    busy.close();
    expect(err).toBeInstanceOf(OAuthError);
    expect(err.message).toBe(`Port ${port} is in use by another program. Close it and try again.`);
  });

  it("ignores the favicon and returns the code", async () => {
    const port = await freePort();
    const w = waitForCode({ port, path: "/callback", state: "st", timeoutMs: 5000, cancel: new AbortController().signal });
    await new Promise((r) => setTimeout(r, 50));
    const fav = await fetch(`http://127.0.0.1:${port}/favicon.ico`);
    expect(fav.status).toBe(404);
    const ok = await fetch(`http://127.0.0.1:${port}/callback?code=XYZ&state=st`);
    expect(await ok.text()).toContain("You can close this tab and return to LightSound.");
    expect(await w).toBe("XYZ");
  });

  it("shows the failure page and rejects on a bad state", async () => {
    const port = await freePort();
    const w = waitForCode({ port, path: "/login", state: "st", timeoutMs: 5000, cancel: new AbortController().signal });
    w.catch(() => {});
    await new Promise((r) => setTimeout(r, 50));
    const res = await fetch(`http://127.0.0.1:${port}/login?code=X&state=nope`);
    const html = await res.text();
    expect(html).toContain("Sign-in failed");
    await expect(w).rejects.toMatchObject({ code: "state-mismatch" });
  });

  it("cancel frees the port", async () => {
    const port = await freePort();
    const ac = new AbortController();
    const w = waitForCode({ port, path: "/callback", state: "st", timeoutMs: 30_000, cancel: ac.signal });
    await new Promise((r) => setTimeout(r, 50));
    ac.abort();
    const err = await w.catch((e) => e);
    expect(err.message).toBe("Sign-in cancelled.");
    const probe = createServer();
    await new Promise<void>((r, j) => probe.once("error", j).listen(port, "127.0.0.1", r));
    probe.close();
  });

  it("times out with the redirect hint", async () => {
    const port = await freePort();
    await expect(
      waitForCode({ port, path: "/callback", state: "s", timeoutMs: 30, cancel: new AbortController().signal }),
    ).rejects.toMatchObject({ code: "timeout" });
  });
});

describe("signIn", () => {
  it("runs the PKCE flow against a fake token endpoint", async () => {
    const port = await freePort();
    let form: URLSearchParams | undefined;
    const f = vi.fn(async (_u: unknown, init?: RequestInit) => {
      form = new URLSearchParams(String(init?.body));
      return json(200, { access_token: "A", refresh_token: "R", expires_in: 3600, scope: "streaming user-read-private" });
    });
    let opened = "";
    const t = await signIn({
      clientId: "cid",
      scopes: ["streaming"],
      redirectPath: "/login",
      cancel: new AbortController().signal,
      port,
      fetch: f as never,
      open: async (url) => {
        opened = url;
        const u = new URL(url);
        void fetch(`http://127.0.0.1:${port}/login?code=CODE&state=${u.searchParams.get("state")}`);
      },
    });
    expect(t.access).toBe("A");
    expect(t.refresh).toBe("R");
    expect(t.scopes).toEqual(["streaming", "user-read-private"]);
    expect(new URL(opened).searchParams.get("redirect_uri")).toBe(`http://127.0.0.1:${port}/login`);
    expect(form?.get("grant_type")).toBe("authorization_code");
    expect(form?.get("code")).toBe("CODE");
    expect(form?.get("redirect_uri")).toBe(`http://127.0.0.1:${port}/login`);
    expect(pkceFromVerifier(form!.get("code_verifier")!).challenge).toBe(new URL(opened).searchParams.get("code_challenge"));
  });

  it("reports a busy port without opening the browser", async () => {
    const busy = createServer();
    await new Promise<void>((r) => busy.listen(0, "127.0.0.1", r));
    const port = (busy.address() as { port: number }).port;
    const open = vi.fn(async () => {});
    await expect(
      signIn({ clientId: "c", scopes: [], redirectPath: "/callback", cancel: new AbortController().signal, port, open }),
    ).rejects.toMatchObject({ code: "port-in-use" });
    busy.close();
    expect(open).not.toHaveBeenCalled();
  });
});

describe("Auth", () => {
  const old: Token = { access: "OLD", refresh: "R", expiresAt: 1000, scopes: ["s"] };
  function setup(fetchImpl: () => Promise<Response>) {
    const store = new TokenStore(dir, plain);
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
