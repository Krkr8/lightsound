// Song lyrics from LRCLIB (https://lrclib.net): a public, keyless lyrics database.
// Time-synced lyrics come as LRC text (`[mm:ss.xx] line`); the frontend parses them.

export const BASE_URL = "https://lrclib.net";
/** Songs kept in the in-memory cache before it starts over. */
const CACHE_LIMIT = 500;
const TIMEOUT_MS = 15_000;

/** LRCLIB asks clients to identify themselves. */
export const userAgent = (version: string): string => `LightSound/${version} (https://github.com/Krkr8/lightsound)`;

export interface Lyrics {
  /** LRC text with time stamps, when LRCLIB has it. */
  synced: string | null;
  /** Lyrics without time stamps. */
  plain: string | null;
  instrumental: boolean;
}

export interface LrcRecord {
  duration?: number | null;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

export function intoLyrics(r: LrcRecord): Lyrics | null {
  const nonempty = (s: unknown) => (typeof s === "string" && s.trim() !== "" ? s : null);
  const l: Lyrics = { synced: nonempty(r.syncedLyrics), plain: nonempty(r.plainLyrics), instrumental: r.instrumental === true };
  return l.synced || l.plain || l.instrumental ? l : null;
}

/** Exact lookup: LRCLIB matches on all four fields (duration within 2 s). */
export function requestUrl(base: string, artist: string, title: string, album: string, durationSecs: number): string {
  const u = new URL(`${base}/api/get`);
  u.searchParams.append("artist_name", artist);
  u.searchParams.append("track_name", title);
  u.searchParams.append("album_name", album);
  u.searchParams.append("duration", String(durationSecs));
  return u.toString();
}

/** Looser lookup used when the exact one misses (album names often differ between services). */
export function searchUrl(base: string, artist: string, title: string): string {
  const u = new URL(`${base}/api/search`);
  u.searchParams.append("artist_name", artist);
  u.searchParams.append("track_name", title);
  return u.toString();
}

export const durationS = (ms: number): number => Math.floor((ms + 500) / 1000);

/** The search hit closest in length to the track, if one is within 3 s and has lyrics. */
export function bestMatch(records: LrcRecord[], durationSecs: number): Lyrics | null {
  let best: { diff: number; l: Lyrics } | null = null;
  for (const r of records) {
    if (typeof r.duration !== "number") continue;
    const diff = Math.abs(r.duration - durationSecs);
    if (diff > 3) continue;
    const l = intoLyrics(r);
    if (l && (!best || diff < best.diff)) best = { diff, l };
  }
  return best?.l ?? null;
}

export interface LyricsOptions {
  base?: string;
  /** App version for the User-Agent. */
  version: string;
  fetch?: typeof fetch;
}

export class LyricsClient {
  private readonly base: string;
  private readonly ua: string;
  private readonly f: typeof fetch;
  /** Results per track URI, including "no lyrics" (null). Errors are not cached. */
  private readonly cache = new Map<string, Lyrics | null>();

  constructor(o: LyricsOptions) {
    this.base = (o.base ?? BASE_URL).replace(/\/+$/, "");
    this.ua = userAgent(o.version);
    this.f = o.fetch ?? ((...a) => fetch(...a));
  }

  private request(url: string): Promise<Response> {
    return this.f(url, { headers: { "User-Agent": this.ua }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  }

  async get(uri: string, artist: string, title: string, album: string, durationMs: number): Promise<Lyrics | null> {
    if (this.cache.has(uri)) return this.cache.get(uri) ?? null;
    const secs = durationS(durationMs);
    const exact = await this.request(requestUrl(this.base, artist, title, album, secs));
    let found: Lyrics | null = null;
    if (exact.status === 200) found = intoLyrics((await exact.json()) as LrcRecord);
    // 4xx: not found, or a lookup LRCLIB can't do (e.g. no album name); try the search.
    else if (exact.status < 400 || exact.status > 499) throw new Error(`lyrics service answered ${exact.status}`);
    if (!found) {
      const resp = await this.request(searchUrl(this.base, artist, title));
      if (!resp.ok) throw new Error(`lyrics service answered ${resp.status}`);
      found = bestMatch((await resp.json()) as LrcRecord[], secs);
    }
    if (this.cache.size >= CACHE_LIMIT) this.cache.clear();
    this.cache.set(uri, found);
    return found;
  }
}
