/** Thin client for the Spotify Web API (2026 Development Mode endpoint set). */
import { Budget } from "./budget";
import * as m from "./models";
import { OAuthError } from "./oauth";
import { Recent } from "./recent";
import type { TokenKind } from "./types";

const BASE = "https://api.spotify.com/v1";
/** A Retry-After above this many seconds is treated as a quota block, not a pause. */
const LONG_LIMIT_SECS = 60;
/** Pause before a read whose connection failed is tried again. */
const RETRY_MS = 300;

export type ApiErrorKind = "unauthorized" | "rate-limited" | "http" | "network";

export class ApiError extends Error {
  constructor(
    readonly kind: ApiErrorKind,
    message: string,
    readonly status?: number,
    /** Seconds Spotify asked us to wait (rate-limited only). */
    readonly retryAfter?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
  static unauthorized = () => new ApiError("unauthorized", "Not signed in to your Spotify library.");
  static rateLimited = (secs: number) => new RateLimited(secs);
  static http = (status: number, text: string) => new ApiError("http", `Spotify returned ${status}: ${text}`, status);
  static network = (msg: string) => new ApiError("network", `Network error: ${msg}`);
}

/** A 429, or an automatic call refused while a long rate limit is in force. */
export class RateLimited extends ApiError {
  constructor(secs: number) {
    super("rate-limited", `Spotify is rate limiting requests. Try again in ${secs} s.`, 429, secs);
    this.name = "RateLimited";
  }
}

export type Opts = { automatic?: boolean };
export interface TokenSource { accessToken(kind: TokenKind, force?: boolean): Promise<string> }
export interface WebApiOptions {
  base?: string;
  fetch?: typeof fetch;
  budget?: Budget;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/** Sets `album` on tracks that lack one (album endpoints return tracks without it). */
export function fillAlbum(tracks: m.Track[], album: m.AlbumRef): void {
  for (const t of tracks) if (!t.album) t.album = album;
}

/**
 * What we read of a playlist and its songs. Asked for everything, Spotify adds the list of countries
 * each song and album is sold in, and a playlist's details repeat its first 100 songs: about ten times the data.
 */
const PLAYLIST_FIELDS = "id,name,uri,description,images,owner(id,display_name,uri),items(total)";
const TRACK_FIELDS = "type,id,name,uri,duration_ms,explicit,is_local,is_playable,artists(id,name,uri),album(id,name,uri,images)";
const PLAYLIST_ITEM_FIELDS = `limit,offset,total,next,items(added_at,item(${TRACK_FIELDS}))`;

/** Splits URIs into request-sized chunks (Spotify accepts at most 40 per library call). */
export function chunksOf40<T>(items: readonly T[]): T[][] {
  return chunks(items, 40);
}
function chunks<T>(items: readonly T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += n) out.push(items.slice(i, i + n));
  return out;
}

/** Percent-encodes a query-string value (form-urlencoded rules, spaces as %20). */
export function encodeQuery(q: string): string {
  return encodeURIComponent(q).replace(/[!'()~]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}

/** Body for `PUT /me/player/play`: a context (album/playlist) or a list of tracks. */
export function playBody(contextUri: string | null, uris: string[], startUri: string | null, positionMs?: number): Record<string, unknown> {
  const b: Record<string, unknown> = contextUri !== null ? { context_uri: contextUri } : { uris };
  if (startUri !== null) b.offset = { uri: startUri };
  if (positionMs !== undefined) b.position_ms = Math.round(positionMs);
  return b;
}

/** Appends `device_id` to a player path when a specific device is targeted. */
export function withDevice(path: string, device: string | null | undefined): string {
  return device == null ? path : `${path}${path.includes("?") ? "&" : "?"}device_id=${encodeQuery(device)}`;
}

/** Player volume (0..65535) to Web API percent. */
export function volumePercent(v: number): number {
  return Math.floor((v * 100 + 32767) / 65535);
}

/** Seconds to wait after a 429; default 5, capped at 30. */
export function retryAfterSecs(header: string | null | undefined): number {
  return header != null && /^\s*\d+\s*$/.test(header) ? Math.min(Number(header), 30) : 5;
}

type Method = "GET" | "POST" | "PUT" | "DELETE";

export class WebApi {
  private readonly base: string;
  private readonly f: typeof fetch;
  readonly budget: Budget;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  // Catalogue pages hardly change: going back to one needn't spend requests again.
  readonly #albums = new Recent<m.Album>();
  readonly #artists = new Recent<m.Artist>();
  readonly #releases = new Recent<m.Paging<m.AlbumSummary>>();

  constructor(private readonly auth: TokenSource, o: WebApiOptions = {}) {
    this.base = o.base ?? BASE;
    this.f = o.fetch ?? ((...a) => fetch(...a));
    this.budget = o.budget ?? new Budget();
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = o.now ?? Date.now;
  }

  /** Sends a request with auth; refreshes once on 401 and waits once on a short 429. */
  private async send(method: Method, path: string, body: unknown, o: Opts): Promise<string> {
    const automatic = o.automatic ?? false;
    const until = this.budget.blockedUntil;
    if (automatic && until !== null) throw ApiError.rateLimited(Math.max(1, Math.ceil((until - this.now()) / 1000)));
    let access = await this.token(false);
    let refreshed = false;
    let waited = false;
    for (;;) {
      const headers: Record<string, string> = { Authorization: `Bearer ${access}` };
      let payload: string | undefined;
      if (body !== undefined) {
        headers["Content-Type"] = "application/json";
        payload = JSON.stringify(body);
      } else if (method !== "GET") headers["Content-Length"] = "0";
      this.budget.record(automatic, this.now());
      let resp: Response;
      try {
        resp = await this.f(`${this.base}${path}`, { method, headers, body: payload });
      } catch (e) {
        throw ApiError.network(e instanceof Error ? e.message : String(e));
      }
      const status = resp.status;
      if (status === 401 && !refreshed) {
        refreshed = true;
        access = await this.token(true);
      } else if (status === 429) {
        const header = resp.headers.get("retry-after");
        const raw = header !== null && /^\s*\d+\s*$/.test(header) ? Number(header) : null;
        if (raw !== null && raw > LONG_LIMIT_SECS) {
          this.budget.block(this.now() + raw * 1000);
          throw ApiError.rateLimited(raw);
        }
        const secs = retryAfterSecs(header);
        if (waited) throw ApiError.rateLimited(secs);
        waited = true;
        await this.sleep(secs * 1000);
      } else if (resp.ok) {
        try {
          return await resp.text();
        } catch (e) {
          throw ApiError.network(e instanceof Error ? e.message : String(e));
        }
      } else if (status === 401) {
        throw ApiError.unauthorized();
      } else {
        throw ApiError.http(status, await resp.text().catch(() => ""));
      }
    }
  }

  private async token(force: boolean): Promise<string> {
    try {
      return await this.auth.accessToken("webapi", force);
    } catch (e) {
      // Not signed in or revoked: sign in again. Anything else (offline, 5xx) is transient.
      if (e instanceof OAuthError && e.code !== "revoked") throw ApiError.network(e.message);
      throw ApiError.unauthorized();
    }
  }

  /** A read whose connection fails is tried once more: one dropped connection shouldn't empty a page. */
  private async read(path: string, o: Opts): Promise<string> {
    try {
      return await this.send("GET", path, undefined, o);
    } catch (e) {
      if (!(e instanceof ApiError) || e.kind !== "network") throw e;
      await this.sleep(RETRY_MS);
      return this.send("GET", path, undefined, o);
    }
  }

  private async getJson(path: string, o: Opts): Promise<unknown> {
    const text = await this.read(path, o);
    try {
      return JSON.parse(text);
    } catch (e) {
      throw ApiError.http(200, `unexpected response: ${(e as Error).message}`);
    }
  }
  private async run(method: Method, path: string, body: unknown, o: Opts): Promise<void> {
    await this.send(method, path, body, o);
  }

  me = async (o: Opts = {}) => m.userProfile(await this.getJson("/me", o));
  myPlaylists = async (offset = 0, o: Opts = {}) =>
    m.paging(await this.getJson(`/me/playlists?limit=50&offset=${offset}`, o), m.playlistSummary);
  playlist = async (id: string, o: Opts = {}) => m.playlist(await this.getJson(`/playlists/${id}?fields=${encodeQuery(PLAYLIST_FIELDS)}`, o));
  playlistItems = async (id: string, offset = 0, o: Opts = {}) =>
    m.paging(await this.getJson(`/playlists/${id}/items?limit=100&offset=${offset}&fields=${encodeQuery(PLAYLIST_ITEM_FIELDS)}`, o), m.playlistItem);

  async search(q: string, types: string[], offset = 0, o: Opts = {}) {
    return m.searchResults(await this.getJson(`/search?q=${encodeQuery(q)}&type=${types.join(",")}&limit=10&offset=${offset}`, o));
  }
  savedTracks = async (offset = 0, o: Opts = {}) =>
    m.paging(await this.getJson(`/me/tracks?limit=50&offset=${offset}`, o), m.savedTrack);
  /** How many songs are liked, without downloading a page of them. */
  savedTotal = async (o: Opts = {}) => m.paging(await this.getJson("/me/tracks?limit=1", o), m.savedTrack).total;
  savedAlbums = async (offset = 0, o: Opts = {}) =>
    m.paging(await this.getJson(`/me/albums?limit=50&offset=${offset}`, o), m.savedAlbum);
  async followedArtists(after: string | null = null, o: Opts = {}) {
    const a = after ? `&after=${encodeQuery(after)}` : "";
    return m.followedArtists(await this.getJson(`/me/following?type=artist&limit=50${a}`, o));
  }

  /** Drops remembered albums and artists (on log-out). */
  forget(): void {
    this.#albums.clear();
    this.#artists.clear();
    this.#releases.clear();
  }
  album = (id: string, o: Opts = {}) =>
    this.#albums.get(id, async () => {
      const a = m.album(await this.getJson(`/albums/${id}`, o));
      if (a.tracks) fillAlbum(a.tracks.items, m.albumToRef(a));
      return a;
    });
  async albumTracks(id: string, offset = 0, o: Opts = {}) {
    const a = await this.album(id, o);
    const page = m.paging(await this.getJson(`/albums/${id}/tracks?limit=50&offset=${offset}`, o), m.track);
    fillAlbum(page.items, m.albumToRef(a));
    return page;
  }
  artist = (id: string, o: Opts = {}) =>
    this.#artists.get(id, async () => m.artist(await this.getJson(`/artists/${id}`, o)));
  artistAlbums = (id: string, groups: string, offset = 0, o: Opts = {}) => {
    const path = `/artists/${id}/albums?include_groups=${encodeQuery(groups)}&limit=10&offset=${offset}`;
    return this.#releases.get(path, async () => m.paging(await this.getJson(path, o), m.albumSummary));
  };
  recentlyPlayed = async (o: Opts = {}) =>
    m.paging(await this.getJson("/me/player/recently-played?limit=50", o), m.playHistory).items;
  topArtists = async (o: Opts = {}) =>
    m.paging(await this.getJson("/me/top/artists?limit=10&time_range=short_term", o), m.artist).items;
  topTracks = async (o: Opts = {}) =>
    m.paging(await this.getJson("/me/top/tracks?limit=10&time_range=short_term", o), m.track).items;
  queue = async (o: Opts = {}) => m.queue(await this.getJson("/me/player/queue", o));
  addToQueue = (uri: string, o: Opts = {}) => this.run("POST", `/me/player/queue?uri=${encodeQuery(uri)}`, undefined, o);
  async devices(o: Opts = {}) {
    const d = (await this.getJson("/me/player/devices", o)) as { devices?: unknown[] } | null;
    return (d?.devices ?? []).map(m.device);
  }
  transferPlayback = (deviceId: string, play: boolean, o: Opts = {}) =>
    this.run("PUT", "/me/player", { device_ids: [deviceId], play }, o);

  /** Order-preserving; splits into chunks of 40 URIs, all asked at once. */
  async libraryContains(uris: string[], o: Opts = {}): Promise<boolean[]> {
    const parts = await Promise.all(chunksOf40(uris).map(async (c) => {
      const part = await this.getJson(`/me/library/contains?uris=${encodeQuery(c.join(","))}`, o);
      return c.map((_, i) => Array.isArray(part) && Boolean(part[i]));
    }));
    return parts.flat();
  }
  async saveToLibrary(uris: string[], o: Opts = {}) {
    for (const c of chunksOf40(uris)) await this.run("PUT", "/me/library", { uris: c }, o);
  }
  async removeFromLibrary(uris: string[], o: Opts = {}) {
    for (const c of chunksOf40(uris)) await this.run("DELETE", "/me/library", { uris: c }, o);
  }

  // ---- Player control. `device`: a Connect device id, or null for whichever is active ----

  /** What is playing and where; null when nothing is (Spotify answers 204). */
  async currentPlayback(o: Opts = {}): Promise<m.CurrentPlayback | null> {
    const text = await this.read("/me/player", o);
    if (!text.trim()) return null;
    try {
      return m.currentPlayback(JSON.parse(text));
    } catch (e) {
      throw ApiError.http(200, `unexpected response: ${(e as Error).message}`);
    }
  }
  playOn = (device: string | null, body?: unknown, o: Opts = {}) => this.run("PUT", withDevice("/me/player/play", device), body, o);
  pauseOn = (device: string | null, o: Opts = {}) => this.run("PUT", withDevice("/me/player/pause", device), undefined, o);
  nextOn = (device: string | null, o: Opts = {}) => this.run("POST", withDevice("/me/player/next", device), undefined, o);
  previousOn = (device: string | null, o: Opts = {}) => this.run("POST", withDevice("/me/player/previous", device), undefined, o);
  seekOn = (device: string | null, positionMs: number, o: Opts = {}) =>
    this.run("PUT", withDevice(`/me/player/seek?position_ms=${positionMs}`, device), undefined, o);
  volumeOn = (device: string | null, percent: number, o: Opts = {}) =>
    this.run("PUT", withDevice(`/me/player/volume?volume_percent=${percent}`, device), undefined, o);
  shuffleOn = (device: string | null, on: boolean, o: Opts = {}) =>
    this.run("PUT", withDevice(`/me/player/shuffle?state=${on}`, device), undefined, o);
  /** `state`: "off" | "context" | "track". */
  repeatOn = (device: string | null, state: string, o: Opts = {}) =>
    this.run("PUT", withDevice(`/me/player/repeat?state=${state}`, device), undefined, o);

  /** New private playlist for the current user. */
  async createPlaylist(name: string, o: Opts = {}) {
    const text = await this.send("POST", "/me/playlists", { name, public: false }, o);
    try {
      return m.playlistSummary(JSON.parse(text));
    } catch (e) {
      throw ApiError.http(201, `unexpected response: ${(e as Error).message}`);
    }
  }
  /** Appends tracks to a playlist the user owns, 100 per request (the API's limit). */
  async addToPlaylist(id: string, uris: string[], o: Opts = {}) {
    for (const c of chunks(uris, 100)) await this.run("POST", `/playlists/${id}/items`, { uris: c }, o);
  }
}
