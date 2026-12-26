/** Thin client for the Spotify Web API (the endpoints of the Personal tier, formerly Development Mode). */
import { Budget } from "./budget";
import { limitMessage } from "./limitText";
import * as m from "./models";
import { OAuthError } from "./oauth";
import { Recent } from "./recent";
import type { TokenKind } from "./types";

const BASE = "https://api.spotify.com/v1";
/** A Retry-After up to this many seconds is waited out; a longer one is a limit that the user is told about. */
const LONG_LIMIT_SECS = 60;
/** Player commands wait no longer than this: a pause carried out half a minute later is wrong. */
const PLAYER_PATIENCE_SECS = 5;
/** From this many seconds the user is told why nothing happens. */
const TELL_SECS = 10;
/** Pause before a read whose connection failed is tried again. */
const RETRY_MS = 300;
/** A connection can die without a word (after sleep, say): a request that takes longer than this has failed. */
export const REQUEST_MS = 15_000;
export const OFFLINE = "Couldn't reach Spotify. Check your internet connection.";

export type ApiErrorKind = "unauthorized" | "rate-limited" | "http" | "network";

function errorIn(body: string): { message?: unknown; reason?: unknown } {
  try {
    return (JSON.parse(body) as { error?: { message?: unknown; reason?: unknown } } | null)?.error ?? {};
  } catch {
    return {}; // not JSON
  }
}

/** What to tell the user about an error response; Spotify's own words are only used when they say more. */
function explain(status: number, body: string): string {
  if (status >= 500) return `Spotify has a problem right now (${status}). Try again in a moment.`;
  const error = errorIn(body);
  const said = typeof error.message === "string" ? error.message : "";
  if (error.reason === "NO_ACTIVE_DEVICE") return "No Spotify device is active. Start a song here or open Spotify on another device.";
  if (error.reason === "PREMIUM_REQUIRED") return "Spotify Premium is required for that.";
  if (/restriction violated/i.test(said)) return "Spotify doesn't allow that right now.";
  return said ? `Spotify said: ${said} (${status})` : `Spotify answered with an error (${status}).`;
}

export class ApiError extends Error {
  constructor(
    readonly kind: ApiErrorKind,
    message: string,
    readonly status?: number,
    /** Seconds Spotify asked us to wait (rate-limited only). */
    readonly retryAfter?: number,
    /** What really happened, for the log. */
    cause?: unknown,
  ) {
    super(message, { cause });
    this.name = "ApiError";
  }
  static unauthorized = () => new ApiError("unauthorized", "Not signed in to your Spotify library.");
  static rateLimited = (secs: number, now?: number) => new RateLimited(secs, now);
  static http = (status: number, body: string) => new ApiError("http", explain(status, body), status, undefined, body);
  static unreadable = (cause: unknown) => new ApiError("http", "Spotify sent an answer LightSound couldn't read.", undefined, undefined, cause);
  static network = (cause: unknown) => new ApiError("network", OFFLINE, undefined, undefined, cause);
}

/** A 429, or a call refused here while a long rate limit is in force. */
export class RateLimited extends ApiError {
  constructor(secs: number, now = Date.now()) {
    super("rate-limited", limitMessage(now + secs * 1000, now), 429, secs);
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
const PLAYLIST_FIELDS = "id,name,uri,description,images,owner(id,display_name,uri),snapshot_id,items(total)";
const TRACK_FIELDS = "type,id,name,uri,duration_ms,explicit,is_local,is_playable,artists(id,name,uri),album(id,name,uri,images),images,show(name,images)";
/** Without it, Spotify leaves podcast episodes out or sends them as broken songs. */
const TYPES = "additional_types=track,episode";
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

/** Seconds to wait after a 429; 5 when Spotify doesn't say. */
export function retryAfterSecs(header: string | null | undefined): number {
  return header != null && /^\s*\d+\s*$/.test(header) ? Number(header) : 5;
}

type Method = "GET" | "POST" | "PUT" | "DELETE";

/**
 * The addresses that share a limit: `/me/tracks?limit=50` and `/me/tracks/contains` are "me/tracks",
 * `/albums/x/tracks` is "albums". Changes count apart, so a limit on asking what is playing leaves
 * Pause working.
 */
export function limitGroup(method: string, path: string): string {
  const [first = "", second] = path.split("?")[0].split("/").filter(Boolean);
  const group = first === "me" && second ? `me/${second}` : first;
  return method === "GET" ? group : `change ${group}`;
}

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
    const group = limitGroup(method, path);
    const until = automatic ? this.budget.blockedUntil : this.budget.blocked(group);
    if (until !== null) throw ApiError.rateLimited(Math.max(1, Math.ceil((until - this.now()) / 1000)), this.now());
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
        resp = await this.f(`${this.base}${path}`, { method, headers, body: payload, signal: AbortSignal.timeout(REQUEST_MS) });
      } catch (e) {
        throw ApiError.network(e);
      }
      const status = resp.status;
      if (status === 401 && !refreshed) {
        refreshed = true;
        access = await this.token(true);
      } else if (status === 429) {
        const secs = retryAfterSecs(resp.headers.get("retry-after"));
        const until = this.now() + secs * 1000;
        const quota = errorIn(await resp.text().catch(() => "")).reason === "QUOTA_EXCEEDED";
        // The app's share is used up: asking again only makes it worse.
        if (secs > LONG_LIMIT_SECS || quota) {
          const rest = Math.max(secs, LONG_LIMIT_SECS);
          this.budget.block(this.now() + rest * 1000, group);
          throw ApiError.rateLimited(rest, this.now());
        }
        if (waited || (group === "change me/player" && secs > PLAYER_PATIENCE_SECS)) throw ApiError.rateLimited(secs, this.now());
        if (secs >= TELL_SECS && !automatic) this.budget.announce(until);
        waited = true;
        await this.sleep(secs * 1000);
      } else if (resp.ok) {
        try {
          return await resp.text();
        } catch (e) {
          throw ApiError.network(e);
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
      if (e instanceof OAuthError && e.code !== "revoked") throw ApiError.network(e);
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
      throw ApiError.unreadable(e);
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
    m.paging(await this.getJson(`/playlists/${id}/items?limit=100&offset=${offset}&${TYPES}&fields=${encodeQuery(PLAYLIST_ITEM_FIELDS)}`, o), m.playlistItem);

  async search(q: string, types: string[], offset = 0, o: Opts = {}) {
    return m.searchResults(await this.getJson(`/search?q=${encodeQuery(q)}&type=${types.join(",")}&limit=10&offset=${offset}`, o));
  }
  savedTracks = async (offset = 0, limit = 50, o: Opts = {}) =>
    m.paging(await this.getJson(`/me/tracks?limit=${limit}&offset=${offset}`, o), m.savedTrack);
  savedAlbums = async (offset = 0, limit = 50, o: Opts = {}) =>
    m.paging(await this.getJson(`/me/albums?limit=${limit}&offset=${offset}`, o), m.savedAlbum);
  async followedArtists(after: string | null = null, o: Opts = {}) {
    const a = after ? `&after=${encodeQuery(after)}` : "";
    return m.followedArtists(await this.getJson(`/me/following?type=artist&limit=50${a}`, o));
  }

  /** Another Client ID starts without limits. */
  newApp(): void {
    this.budget.clear();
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
  track = async (id: string, o: Opts = {}) => m.track(await this.getJson(`/tracks/${id}`, o));
  artist = (id: string, o: Opts = {}) =>
    this.#artists.get(id, async () => m.artist(await this.getJson(`/artists/${id}`, o)));
  artistAlbums = (id: string, groups: string, offset = 0, o: Opts = {}) => {
    const path = `/artists/${id}/albums?include_groups=${encodeQuery(groups)}&limit=10&offset=${offset}`;
    return this.#releases.get(path, async () => m.paging(await this.getJson(path, o), m.albumSummary));
  };
  /** `after` (ms epoch): only what was played since. */
  recentlyPlayed = async (after: number | null = null, o: Opts = {}) =>
    m.paging(await this.getJson(`/me/player/recently-played?limit=50${after === null ? "" : `&after=${after}`}`, o), m.playHistory).items;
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
    for (const c of chunksOf40(uris)) await this.run("PUT", `/me/library?uris=${encodeQuery(c.join(","))}`, undefined, o);
  }
  async removeFromLibrary(uris: string[], o: Opts = {}) {
    for (const c of chunksOf40(uris)) await this.run("DELETE", `/me/library?uris=${encodeQuery(c.join(","))}`, undefined, o);
  }

  // ---- Player control. `device`: a Connect device id, or null for whichever is active ----

  /** What is playing and where; null when nothing is (Spotify answers 204). */
  async currentPlayback(o: Opts = {}): Promise<m.CurrentPlayback | null> {
    const text = await this.read(`/me/player?${TYPES}`, o);
    if (!text.trim()) return null;
    try {
      return m.currentPlayback(JSON.parse(text));
    } catch (e) {
      throw ApiError.unreadable(e);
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
      throw ApiError.unreadable(e);
    }
  }
  /** Appends tracks to a playlist the user owns, 100 per request (the API's limit). */
  async addToPlaylist(id: string, uris: string[], o: Opts = {}) {
    for (const c of chunks(uris, 100)) await this.run("POST", `/playlists/${id}/items`, { uris: c }, o);
  }
  /** New name and description. Spotify ignores an empty description; a space clears it. */
  editPlaylist = (id: string, name: string, description: string, o: Opts = {}) =>
    this.run("PUT", `/playlists/${id}`, { name, description: description.trim() || " " }, o);
  /**
   * Takes songs out of a playlist, every copy of each. `snapshot`: the version of the playlist they
   * were seen in. Returns the new version.
   */
  async removeFromPlaylist(id: string, uris: string[], snapshot: string | null, o: Opts = {}): Promise<string | null> {
    for (const c of chunks(uris, 100)) {
      snapshot = await this.changePlaylist("DELETE", id, { items: c.map((uri) => ({ uri })) }, snapshot, o);
    }
    return snapshot;
  }
  /** Moves the song at `from` so that it ends up at `to`. Returns the new version of the playlist. */
  moveInPlaylist = (id: string, from: number, to: number, snapshot: string | null, o: Opts = {}): Promise<string | null> =>
    this.changePlaylist("PUT", id, { range_start: from, insert_before: to > from ? to + 1 : to, range_length: 1 }, snapshot, o);
  private async changePlaylist(method: Method, id: string, body: object, snapshot: string | null, o: Opts): Promise<string | null> {
    const text = await this.send(method, `/playlists/${id}/items`, snapshot ? { ...body, snapshot_id: snapshot } : body, o);
    try {
      const now = (JSON.parse(text) as { snapshot_id?: unknown }).snapshot_id;
      return typeof now === "string" ? now : null;
    } catch {
      return null; // The change was made; the next look at the playlist tells its version.
    }
  }
}
