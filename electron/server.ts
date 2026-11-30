import http from "node:http";
import { readFile, realpath } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import type { AddressInfo } from "node:net";

export const CSP = [
  "default-src 'self'",
  "script-src 'self' https://sdk.scdn.co",
  "connect-src 'self' https://*.spotify.com https://*.scdn.co wss://*.spotify.com wss://*.spotify.com:*",
  "img-src 'self' data: blob: https://i.scdn.co https://*.scdn.co https://*.spotifycdn.com",
  "media-src 'self' blob: https://*.scdn.co https://*.spotifycdn.com",
  "frame-src https://sdk.scdn.co",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
].join("; ");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

/** Serve static files from `root` on 127.0.0.1 at an ephemeral port; nothing outside `root` is reachable. */
export async function startServer(root: string): Promise<{ port: number; close(): Promise<void> }> {
  const base = await realpath(resolve(root));

  const server = http.createServer(async (req, res) => {
    const send = (status: number, body: string | Buffer, type = "text/plain; charset=utf-8") => {
      res.writeHead(status, {
        "Content-Type": type,
        "Content-Security-Policy": CSP,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      });
      res.end(req.method === "HEAD" ? undefined : body);
    };
    try {
      if (req.method !== "GET" && req.method !== "HEAD") return send(405, "Method Not Allowed");
      const rawPath = (req.url ?? "/").split(/[?#]/)[0];
      let path: string;
      try {
        path = decodeURIComponent(rawPath);
      } catch {
        return send(404, "Not found");
      }
      if (path.includes("\0") || path.includes("\\") || !path.startsWith("/") || path.startsWith("//")) {
        return send(404, "Not found");
      }
      if (path.split("/").some((seg) => seg === "..")) return send(404, "Not found");
      if (path.endsWith("/")) path += "index.html";
      const file = resolve(join(base, path));
      if (!file.startsWith(base + sep)) return send(404, "Not found");
      // Resolve symlinks and re-check containment.
      const real = await realpath(file);
      if (!real.startsWith(base + sep)) return send(404, "Not found");
      const data = await readFile(real);
      send(200, data, MIME[extname(real).toLowerCase()] ?? "application/octet-stream");
    } catch {
      send(404, "Not found");
    }
  });

  await new Promise<void>((ok, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", ok);
  });
  const { port } = server.address() as AddressInfo;
  return {
    port,
    close: () =>
      new Promise<void>((ok) => {
        server.close(() => ok());
        server.closeAllConnections();
      }),
  };
}
