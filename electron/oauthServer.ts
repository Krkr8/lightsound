// PKCE and the one-shot redirect listener for the Linux app (Windows does this in Rust).
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { APP_NAME, errors, OAuthError, parseCallback } from "../core/oauth";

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
