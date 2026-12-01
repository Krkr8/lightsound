import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";

export const AUTHORIZE_URL = "https://accounts.spotify.com/authorize";
export const TOKEN_URL = "https://accounts.spotify.com/api/token";
export const APP_NAME = "LightSound";

export type OAuthCode =
  | "port-in-use"
  | "denied"
  | "state-mismatch"
  | "timeout"
  | "cancelled"
  | "http"
  | "no-refresh-token"
  | "revoked";

export class OAuthError extends Error {
  constructor(
    readonly code: OAuthCode,
    message: string,
  ) {
    super(message);
    this.name = "OAuthError";
  }
}

export const errors = {
  portInUse: (p: number) => new OAuthError("port-in-use", `Port ${p} is in use by another program. Close it and try again.`),
  denied: (e: string) => new OAuthError("denied", `Spotify sign-in was cancelled (${e}).`),
  stateMismatch: () => new OAuthError("state-mismatch", "The sign-in response did not match this request. Try again."),
  timeout: () =>
    new OAuthError(
      "timeout",
      'Sign-in timed out. If Spotify showed "redirect_uri: Not matching configuration", the redirect URI in your Spotify app doesn\'t exactly match. Fix it and try again.',
    ),
  cancelled: () => new OAuthError("cancelled", "Sign-in cancelled."),
  http: (m: string) => new OAuthError("http", `Sign-in failed: ${m}`),
  noRefreshToken: () => new OAuthError("no-refresh-token", "Spotify did not return a refresh token."),
  revoked: () => new OAuthError("revoked", "Your Spotify library access expired. Connect your library again."),
};

const b64url = (b: Buffer) => b.toString("base64url");

export function pkceFromVerifier(verifier: string): { verifier: string; challenge: string } {
  return { verifier, challenge: b64url(createHash("sha256").update(verifier).digest()) };
}

const ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
export function randomString(len: number): string {
  // 248 is the largest multiple of 62 below 256, so the modulo stays unbiased.
  let out = "";
  while (out.length < len) {
    for (const b of randomBytes(len * 2)) if (b < 248 && out.length < len) out += ALNUM[b % 62];
  }
  return out;
}

export function newPkce() {
  return pkceFromVerifier(randomString(64));
}

export function authorizeUrl(clientId: string, redirect: string, scopes: string[], challenge: string, state: string): string {
  const u = new URL(AUTHORIZE_URL);
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("redirect_uri", redirect);
  u.searchParams.set("code_challenge_method", "S256");
  u.searchParams.set("code_challenge", challenge);
  u.searchParams.set("scope", scopes.join(" "));
  u.searchParams.set("state", state);
  return u.toString();
}

/** Extracts the authorization code from the redirect's request target (path and query). */
export function parseCallback(target: string, expectedState: string): string {
  let u: URL;
  try {
    u = new URL(target, "http://localhost");
  } catch (e) {
    throw errors.http((e as Error).message);
  }
  if (u.searchParams.get("state") !== expectedState) throw errors.stateMismatch();
  const err = u.searchParams.get("error");
  if (err) throw errors.denied(err);
  const code = u.searchParams.get("code");
  if (!code) throw errors.http("no code in redirect");
  return code;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(result: { ok: true } | { ok: false; message: string }): string {
  const body = result.ok
    ? `<h2>Signed in.</h2><p>You can close this tab and return to ${APP_NAME}.</p>`
    : `<h2>Sign-in failed</h2><p>${esc(result.message)}</p>`;
  return `<html><body style="font-family:sans-serif">${body}</body></html>`;
}

/**
 * Listens on 127.0.0.1:`port` until the browser is redirected back to `path` with a code.
 * The port is released before this settles, including on cancel and timeout.
 */
export function waitForCode(opts: {
  port: number;
  path: string;
  state: string;
  timeoutMs: number;
  cancel: AbortSignal;
  /** Called once the port is bound, so the browser opens only when the redirect can land. */
  onListening?: () => void;
}): Promise<string> {
  return new Promise((resolve, reject) => {
    if (opts.cancel.aborted) return reject(errors.cancelled());
    const server = createServer((req, res) => {
      const target = req.url ?? "";
      if (!new URL(target, "http://localhost").pathname.startsWith(opts.path)) {
        res.writeHead(404, { "Content-Length": 0, Connection: "close" });
        res.end();
        return;
      }
      let outcome: { code: string } | { error: OAuthError };
      try {
        outcome = { code: parseCallback(target, opts.state) };
      } catch (e) {
        outcome = { error: e as OAuthError };
      }
      const html = page("code" in outcome ? { ok: true } : { ok: false, message: outcome.error.message });
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Length": Buffer.byteLength(html),
        Connection: "close",
      });
      res.end(html, () => finish(outcome));
    });

    let done = false;
    const timer = setTimeout(() => finish({ error: errors.timeout() }), opts.timeoutMs);
    const onAbort = () => finish({ error: errors.cancelled() });
    opts.cancel.addEventListener("abort", onAbort, { once: true });

    function finish(outcome: { code: string } | { error: OAuthError }): void {
      if (done) return;
      done = true;
      clearTimeout(timer);
      opts.cancel.removeEventListener("abort", onAbort);
      server.close(() => ("code" in outcome ? resolve(outcome.code) : reject(outcome.error)));
      server.closeAllConnections();
    }

    server.once("error", (e: NodeJS.ErrnoException) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      opts.cancel.removeEventListener("abort", onAbort);
      reject(e.code === "EADDRINUSE" ? errors.portInUse(opts.port) : errors.http(e.message));
    });
    server.once("listening", () => opts.onListening?.());
    server.listen(opts.port, "127.0.0.1");
  });
}
