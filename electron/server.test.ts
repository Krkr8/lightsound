import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import http from "node:http";
import { startServer } from "./server";

let srv: Awaited<ReturnType<typeof startServer>>;
let root: string;

/** Raw GET that keeps the path exactly as given (fetch would normalise `..`). */
function raw(path: string): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port: srv.port, path }, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      })
      .on("error", reject);
  });
}

beforeAll(async () => {
  const base = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "ls-srv-"));
  root = join(base, "root");
  mkdirSync(join(root, "assets"), { recursive: true });
  writeFileSync(join(root, "index.html"), "<h1>hi</h1>");
  writeFileSync(join(root, "assets", "a.js"), "1");
  writeFileSync(join(base, "secret.txt"), "SECRET");
  srv = await startServer(root, 0);
});
afterAll(() => srv.close());

describe("server", () => {
  it("serves index.html with the CSP header", async () => {
    const r = await raw("/index.html");
    expect(r.status).toBe(200);
    expect(r.body).toBe("<h1>hi</h1>");
    expect(r.headers["content-type"]).toContain("text/html");
    const csp = String(r.headers["content-security-policy"]);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self' https://sdk.scdn.co");
    expect(csp).toContain("frame-src https://sdk.scdn.co");
    expect((await raw("/assets/a.js")).headers["content-type"]).toContain("javascript");
    expect((await raw("/")).status).toBe(200);
  });

  it("refuses path traversal", async () => {
    for (const p of ["/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/assets/../../secret.txt", "/%252e%252e/secret.txt", "//etc/passwd", "/x%00"]) {
      const r = await raw(p);
      expect(r.status, p).toBe(404);
      expect(r.body).not.toContain("SECRET");
    }
    expect((await raw("/../package.json")).status).toBe(404);
    expect((await raw("/%2e%2e/x")).status).toBe(404);
  });

  it("404 for missing files", async () => {
    const r = await raw("/nope.js");
    expect(r.status).toBe(404);
    expect(String(r.headers["content-security-policy"])).toContain("default-src 'self'");
  });
});

describe("port", () => {
  it("is the same on every start, or a free one when it is taken", async () => {
    const first = await startServer(root, 0);
    const taken = await startServer(root, first.port);
    expect(taken.port).not.toBe(first.port);
    await taken.close();
    await first.close();
    const again = await startServer(root, first.port);
    expect(again.port).toBe(first.port);
    await again.close();
  });
});
