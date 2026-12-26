/**
 * Spotify's metadata service (spclient), for data the 2026 Web API no longer serves to
 * development-mode apps: an artist's top tracks and monthly listeners, songs' total plays, and
 * the contents of playlists the user only follows. Ported from 0.x `player/meta.rs`, which reached the same data through librespot.
 *
 * Requests need only `Authorization: Bearer <token>` from the metadata sign-in (the Spotify
 * desktop Client ID). These calls don't touch the Web API, so they don't count against its
 * call budget.
 */
import type { Image, Paging, PlaylistTrack, Track } from "../models";
import { Recent } from "../recent";
import { Message, joinBytes, writeField, writeUint } from "./proto";

export const SPCLIENT = "https://spclient.wg.spotify.com";
const B62 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const BATCH_PATH = "/extended-metadata/v0/extended-metadata";
/** What a batch request can ask for, from Spotify's ExtensionKind list. */
const TRACK_DETAILS = 10;
const TRACK_PLAYS = 185;
/** Songs per batch request. */
const BATCH = 100;
/** Parallel single track lookups, as in 0.x; only used when a batch request fails. */
const CONCURRENCY = 8;
/** Followed playlists whose song order is kept for their later pages. */
const PLAYLISTS_KEPT = 8;
const TOP_TRACKS = 10;
/** A request that takes longer has failed (its connection may have died without a word). */
const REQUEST_MS = 15_000;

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

interface PlaylistSong { uri: string; added: string | null }

/** Songs of a playlist v2 response, in order; episodes and local files are dropped. */
export function playlistSongs(buf: Uint8Array): PlaylistSong[] {
  const contents = new Message(buf).message(5);
  return (contents?.messages(3) ?? [])
    .map((item) => {
      const ms = item.message(2)?.uint(2);
      return { uri: item.string(1) ?? "", added: ms ? new Date(ms).toISOString() : null };
    })
    .filter((s) => TRACK_URI.test(s.uri));
}

/** A batch request for one kind of data about several URIs. */
export function batchRequest(uris: string[], kind: number): Uint8Array {
  return joinBytes(uris.map((uri) => writeField(2, joinBytes([writeField(1, uri), writeField(2, writeUint(1, kind))]))));
}

/** A batch response as URI → data. Spotify answers in its own order; URIs it has nothing for are left out. */
export function batchEntries(buf: Uint8Array): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  for (const kind of new Message(buf).messages(2)) {
    for (const entry of kind.messages(3)) {
      const uri = entry.string(2);
      const data = entry.message(3)?.bytes(2);
      if (uri && data) out.set(uri, data);
    }
  }
  return out;
}

const count = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null);
const ID = /^[0-9A-Za-z]{22}$/;
const TRACK_URI = /^spotify:track:[0-9A-Za-z]{22}$/;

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
  readonly #top = new Recent<Track[]>();
  readonly #listeners = new Recent<number | null>(200);
  readonly #playlists = new Map<string, PlaylistSong[]>();

  constructor(private readonly opts: MetadataOptions) {
    this.f = opts.fetch ?? fetch;
  }

  private async request(path: string, init: { method?: string; body?: Uint8Array<ArrayBuffer>; headers?: Record<string, string> } = {}): Promise<Response> {
    let token = await this.opts.token(false);
    for (let attempt = 0; ; attempt++) {
      const res = await this.f(`${SPCLIENT}${path}`, {
        ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(REQUEST_MS),
      });
      if (res.status === 401 && attempt === 0) {
        if (this.#refresh?.rejected !== token) this.#refresh = { rejected: token, next: this.opts.token(true) };
        token = await this.#refresh.next;
        continue;
      }
      if (!res.ok) throw new MetadataError(res.status);
      return res;
    }
  }

  private async get(path: string): Promise<Uint8Array> {
    return new Uint8Array(await (await this.request(path)).arrayBuffer());
  }

  /** One kind of data for any number of URIs, 100 per request. */
  private async batch(uris: string[], kind: number): Promise<Map<string, Uint8Array>> {
    const parts: string[][] = [];
    for (let i = 0; i < uris.length; i += BATCH) parts.push(uris.slice(i, i + BATCH));
    const answers = await Promise.all(parts.map(async (part) => {
      const res = await this.request(BATCH_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/x-protobuf" },
        body: batchRequest(part, kind) as Uint8Array<ArrayBuffer>,
      });
      return batchEntries(new Uint8Array(await res.arrayBuffer()));
    }));
    return new Map(answers.flatMap((m) => [...m]));
  }

  async track(id: string): Promise<Track> {
    return decodeTrack(await this.get(`/metadata/4/track/${idToGid(id)}`));
  }

  /** Details of songs, in the order asked for; ones Spotify has nothing for are skipped. */
  songs(uris: string[]): Promise<Track[]> {
    return this.tracks(uris.filter((u) => TRACK_URI.test(u)).map((u) => idToGid(u.split(":")[2])));
  }

  /** Songs in the order asked for; ones Spotify has nothing for are skipped. */
  private async tracks(gids: string[]): Promise<Track[]> {
    return (await this.tracksOrNull(gids)).filter((t) => t !== null);
  }

  /** One entry per gid, null where Spotify has nothing. */
  private async tracksOrNull(gids: string[]): Promise<(Track | null)[]> {
    const uris = gids.map((g) => `spotify:track:${gidToId(g)}`);
    try {
      const found = await this.batch(uris, TRACK_DETAILS);
      const out = uris.map((u) => (found.has(u) ? decodeTrack(found.get(u)!) : null));
      if (out.some((t) => t !== null)) return out;
    } catch (e) {
      // The token is refused: asking song by song would be refused too.
      if (e instanceof MetadataError && e.status === 401) throw e;
    }
    return this.tracksByGid(gids);
  }

  /** Total plays per song, in the order asked for; null where Spotify shows none. */
  async trackPlays(uris: string[]): Promise<(number | null)[]> {
    const found = await this.batch([...new Set(uris.filter((u) => TRACK_URI.test(u)))], TRACK_PLAYS);
    return uris.map((u) => (found.has(u) ? count(new Message(found.get(u)!).uint(3)) : null));
  }

  /** An artist's exact monthly listeners, from their "about" data; null where Spotify shows none. */
  monthlyListeners(id: string): Promise<number | null> {
    if (!ID.test(id)) return Promise.reject(new Error(`Invalid Spotify id: ${id}`));
    return this.#listeners.get(id, async () => {
      const about = (await (await this.request(`/creatorabout/v0/artist-insights/${id}`)).json()) as { monthlyListeners?: unknown };
      return count(about.monthlyListeners);
    });
  }

  /**
   * Fallback for `tracksOrNull`. Looks tracks up 8 at a time; failed lookups stay null. A 401 that
   * survives a refresh stops the whole batch: the token is being refused, not one track.
   */
  private async tracksByGid(gids: string[]): Promise<(Track | null)[]> {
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
    return out;
  }

  async artistTopTracks(id: string): Promise<Track[]> {
    return this.#top.get(id, async () => this.tracks(topTrackGids(await this.get(`/metadata/4/artist/${idToGid(id)}`))));
  }

  /** True once a playlist's songs came from here: its later pages needn't ask the Web API first. */
  hasPlaylist(id: string): boolean {
    return this.#playlists.has(id);
  }

  /** The playlist's songs, downloaded for the first page and reused for the later ones. */
  private async playlist(id: string, offset: number): Promise<PlaylistSong[]> {
    const kept = this.#playlists.get(id);
    if (offset > 0 && kept) return kept;
    const all = playlistSongs(await this.get(`/playlist/v2/playlist/${id}`));
    this.#playlists.delete(id);
    this.#playlists.set(id, all);
    if (this.#playlists.size > PLAYLISTS_KEPT) this.#playlists.delete(this.#playlists.keys().next().value!);
    return all;
  }

  /** Drops everything remembered (on log-out). */
  forget(): void {
    this.#top.clear();
    this.#listeners.clear();
    this.#playlists.clear();
  }

  async playlistTracks(id: string, offset: number, limit: number): Promise<Paging<PlaylistTrack>> {
    if (!ID.test(id)) throw new Error(`Invalid Spotify id: ${id}`);
    const all = await this.playlist(id, offset);
    const page = all.slice(offset, offset + limit);
    const end = offset + page.length;
    const found = await this.tracksOrNull(page.map((s) => idToGid(s.uri.split(":")[2])));
    return {
      items: found.flatMap((t, i) => (t ? [{ ...t, added_at: page[i].added, position: offset + i }] : [])),
      total: all.length,
      offset,
      limit,
      next: end < all.length ? `metadata:${end}` : null,
    };
  }
}
