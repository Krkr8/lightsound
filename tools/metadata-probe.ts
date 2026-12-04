/**
 * Dev-only probe for the metadata sign-in (plan Task 5). Not shipped: nothing imports it.
 *
 * Signs in with the Spotify desktop Client ID on http://127.0.0.1:8989/login, then fetches one
 * artist and one playlist from spclient and writes the raw responses next to the token cache.
 *
 * Run (bundle first, the repo has no TS runner):
 *   npx esbuild tools/metadata-probe.ts --bundle --platform=node --outfile=<dir>/probe.cjs
 *   node <dir>/probe.cjs <outDir> <artistId> <playlistId> [<playlistId> ...]
 *
 * Request shapes, recorded 2026-12-01. All three answered 200 with only the Authorization header
 * (no client-token, no app-platform header):
 *   GET https://spclient.wg.spotify.com/metadata/4/artist/<gid hex>
 *       Authorization: Bearer <metadata token>
 *       → 200 vnd.spotify/metadata-artist, protobuf Artist. top_track (4) holds one TopTracks
 *         list (country 1, track 2 with gid only), already for the account's country.
 *   GET https://spclient.wg.spotify.com/metadata/4/track/<gid hex>
 *       → 200 vnd.spotify/metadata-track, protobuf Track. duration (7) and cover width/height
 *         are zigzag sint32.
 *   GET https://spclient.wg.spotify.com/playlist/v2/playlist/<base-62 id>
 *       → 200 application/x-protobuf, SelectedListContent: length (2), contents (5) → items (3)
 *         → uri (1). Works for an editorial playlist and for a user playlist that the account
 *         follows but doesn't own; both came back complete (not truncated).
 */
import { execFile } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { METADATA_CLIENT_ID, METADATA_SCOPES } from "../core/auth";
import { signIn } from "../electron/signIn";
import type { Token } from "../core/types";
import { idToGid } from "../core/metadata/client";

async function token(dir: string): Promise<Token> {
  const cache = join(dir, "metadata-token.json");
  if (existsSync(cache)) {
    const t = JSON.parse(readFileSync(cache, "utf8")) as Token;
    if (t.expiresAt - Date.now() / 1000 > 60) return t;
  }
  const t = await signIn({
    clientId: METADATA_CLIENT_ID,
    scopes: METADATA_SCOPES,
    redirectPath: "/login",
    cancel: new AbortController().signal,
    open: (url) =>
      new Promise((resolve) => {
        console.log(`Open this to sign in:\n${url}`);
        execFile("xdg-open", [url], () => resolve());
      }),
  });
  writeFileSync(cache, JSON.stringify(t), { mode: 0o600 });
  return t;
}

async function get(t: Token, url: string, extra: Record<string, string> = {}) {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${t.access}`, ...extra } });
  const body = Buffer.from(await res.arrayBuffer());
  console.log(res.status, res.headers.get("content-type"), body.length, url);
  if (!res.ok) console.log(body.toString("utf8").slice(0, 300));
  return { status: res.status, body };
}

async function main() {
  const [dir, artist, ...playlists] = process.argv.slice(2);
  if (!dir || !artist || playlists.length === 0) throw new Error("usage: probe <outDir> <artistId> <playlistId>...");
  const t = await token(dir);
  console.log("scopes:", t.scopes.join(" "));
  const a = await get(t, `https://spclient.wg.spotify.com/metadata/4/artist/${idToGid(artist)}`);
  if (a.status === 200) writeFileSync(join(dir, `artist-${artist}.bin`), a.body);
  for (const p of playlists) {
    const r = await get(t, `https://spclient.wg.spotify.com/playlist/v2/playlist/${p}`);
    if (r.status === 200) writeFileSync(join(dir, `playlist-${p}.bin`), r.body);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
