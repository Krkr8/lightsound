/**
 * Spotify's metadata service (spclient), for data the 2026 Web API no longer serves to
 * development-mode apps: an artist's top tracks and the contents of playlists the user only
 * follows. Ported from 0.x `player/meta.rs`, which reached the same data through librespot.
 *
 * Requests need only `Authorization: Bearer <token>` from the metadata sign-in (the Spotify
 * desktop Client ID). These calls don't touch the Web API, so they don't count against its
 * call budget.
 */
import type { Image, Paging, Track } from "../models";
import { Message } from "./proto";

export const SPCLIENT = "https://spclient.wg.spotify.com";
const B62 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
/** Parallel track lookups, as in 0.x. */
const CONCURRENCY = 8;
const TOP_TRACKS = 10;

export class MetadataError extends Error {
  constructor(readonly status: number) {
    super(`Spotify's metadata service returned ${status}`);
  }
}

/** Base-62 Spotify id → 32 hex characters (the 16-byte gid). */
export function idToGid(id: string): string {
  let n = 0n;
  for (const c of id) {
    const d = B62.indexOf(c);
    if (d < 0) throw new Error(`Invalid Spotify id: ${id}`);
    n = n * 62n + BigInt(d);
  }
  return n.toString(16).padStart(32, "0");
}

/** Bytes → lowercase hex (no Buffer: this also runs in the Windows app's page). */
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/** 32 hex characters (or 16 bytes) → 22-character base-62 Spotify id. */
export function gidToId(gid: string | Uint8Array): string {
  const h = typeof gid === "string" ? gid : hex(gid);
  let n = BigInt(`0x${h || "0"}`);
  let s = "";
  while (n > 0n) {
    s = B62[Number(n % 62n)] + s;
    n /= 62n;
  }
  return s.padStart(22, "0");
}

/** Image.size → pixels, for covers that omit their width. */
const SIZE_PX = [300, 64, 640, 1280];

function images(album: Message): Image[] {
  // Newer responses carry covers in cover_group (17); older ones in cover (9).
  const group = album.message(17)?.messages(1) ?? [];
  const list = group.length ? group : album.messages(9);
  const out = list.flatMap((img) => {
    const id = img.bytes(1);
    if (!id) return [];
    const w = img.sint(3) ?? SIZE_PX[img.uint(2) ?? 0] ?? null;
    const h = img.sint(4) ?? w;
    return [{ url: `https://i.scdn.co/image/${hex(id)}`, width: w, height: h }];
  });
  return out.sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
}

/** A metadata `Track` message → the same Track model the Web API produces. */
export function decodeTrack(buf: Uint8Array): Track {
  const m = new Message(buf);
  const gid = m.bytes(1);
  const id = gid ? gidToId(gid) : null;
  const album = m.message(3);
  const albumGid = album?.bytes(1);
  const albumId = albumGid ? gidToId(albumGid) : null;
  return {
    id,
    name: m.string(2) ?? "",
    uri: id ? `spotify:track:${id}` : "",
    duration_ms: Math.max(0, m.sint(7) ?? 0),
    explicit: m.bool(9),
    artists: m.messages(4).map((a) => {
      const g = a.bytes(1);
      const aid = g ? gidToId(g) : null;
      return { id: aid, name: a.string(2) ?? "", uri: aid ? `spotify:artist:${aid}` : null };
    }),
    album: album
      ? { id: albumId, name: album.string(2) ?? "", uri: albumId ? `spotify:album:${albumId}` : null, images: images(album) }
      : null,
    is_playable: true,
    is_local: false,
  };
}

/** Track URIs of a playlist v2 response, in order; episodes and local files are dropped. */
export function playlistUris(buf: Uint8Array): string[] {
  const contents = new Message(buf).message(5);
  return (contents?.messages(3) ?? [])
    .map((item) => item.string(1) ?? "")
    .filter((u) => /^spotify:track:[0-9A-Za-z]{22}$/.test(u));
}

/** The top-track gids of a metadata `Artist`: the first non-empty country list, as served. */
function topTrackGids(buf: Uint8Array): string[] {
  const lists = new Message(buf).messages(4).map((l) => l.messages(2).flatMap((t) => (t.bytes(1) ? [hex(t.bytes(1)!)] : [])));
  return (lists.find((l) => l.length > 0) ?? []).slice(0, TOP_TRACKS);
}

export type PlaylistSource = "web" | "metadata" | "need-playback";

/**
 * Where a playlist page's tracks come from. An empty Web API page may mean "not yours" (Feb 2026
 * API), so the metadata service is asked, at any offset: its pages continue past 100, and the
 * Web API's real end is never requested because its `next` is null there. Without the metadata
 * sign-in an empty first page asks to connect; an empty later page is just the end. (0.x only
 * asked on the first page, so followed playlists stopped after 100 songs.)
 */
export function playlistSource(offset: number, webEmpty: boolean, hasMetadata: boolean): PlaylistSource {
  if (!webEmpty) return "web";
  if (hasMetadata) return "metadata";
  return offset === 0 ? "need-playback" : "web";
}

export interface MetadataOptions {
  /** Access token of the metadata sign-in; `force` asks for a refreshed one. */
  token(force?: boolean): Promise<string>;
  fetch?: typeof fetch;
}

export class MetadataClient {
  private readonly f: typeof fetch;
  /** One forced refresh per rejected token, shared by all lookups that saw it rejected. */
  #refresh: { rejected: string; next: Promise<string> } | null = null;
  constructor(private readonly opts: MetadataOptions) {
    this.f = opts.fetch ?? fetch;
  }

  private async get(path: string): Promise<Uint8Array> {
    let token = await this.opts.token(false);
    for (let attempt = 0; ; attempt++) {
      const res = await this.f(`${SPCLIENT}${path}`, { headers: { Authorization: `Bearer ${token}` } });
      if (res.status === 401 && attempt === 0) {
        if (this.#refresh?.rejected !== token) this.#refresh = { rejected: token, next: this.opts.token(true) };
        token = await this.#refresh.next;
        continue;
      }
      if (!res.ok) throw new MetadataError(res.status);
      return new Uint8Array(await res.arrayBuffer());
    }
  }

  async track(id: string): Promise<Track> {
    return decodeTrack(await this.get(`/metadata/4/track/${idToGid(id)}`));
  }

  /**
   * Looks tracks up 8 at a time; failed lookups are skipped and the order is kept. A 401 that
   * survives a refresh stops the whole batch: the token is being refused, not one track.
   */
  private async tracksByGid(gids: string[]): Promise<Track[]> {
    const out: (Track | null)[] = new Array(gids.length).fill(null);
    let next = 0;
    let refused: MetadataError | null = null;
    const worker = async () => {
      while (next < gids.length) {
        const i = next++;
        try {
          out[i] = decodeTrack(await this.get(`/metadata/4/track/${gids[i]}`));
        } catch (e) {
          if (e instanceof MetadataError && e.status === 401) {
            refused = e;
            next = gids.length;
          } /* otherwise skipped, as in 0.x */
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, gids.length) }, worker));
    if (refused) throw refused;
    return out.filter((t): t is Track => t !== null);
  }

  async artistTopTracks(id: string): Promise<Track[]> {
    const artist = await this.get(`/metadata/4/artist/${idToGid(id)}`);
    return this.tracksByGid(topTrackGids(artist));
  }

  async playlistTracks(id: string, offset: number, limit: number): Promise<Paging<Track>> {
    if (!/^[0-9A-Za-z]{22}$/.test(id)) throw new Error(`Invalid Spotify id: ${id}`);
    const all = playlistUris(await this.get(`/playlist/v2/playlist/${id}`));
    const page = all.slice(offset, offset + limit);
    const end = offset + page.length;
    return {
      items: await this.tracksByGid(page.map((u) => idToGid(u.split(":")[2]))),
      total: all.length,
      offset,
      limit,
      next: end < all.length ? `metadata:${end}` : null,
    };
  }
}
