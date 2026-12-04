import { createServer } from "node:net";
import { describe, expect, it, vi } from "vitest";
import { OAuthError } from "../core/oauth";
import { newPkce, pkceFromVerifier, waitForCode } from "./oauthServer";
import { signIn } from "./signIn";

async function freePort(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const p = (s.address() as { port: number }).port;
  await new Promise((r) => s.close(r));
  return p;
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe("pkce", () => {
  it("matches the RFC 7636 vector", () => {
    expect(pkceFromVerifier("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk").challenge).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });
  it("makes a 64 character url-safe verifier", () => {
    const p = newPkce();
    expect(p.verifier).toMatch(/^[A-Za-z0-9_-]{64}$/);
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
