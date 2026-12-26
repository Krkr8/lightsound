import { api, type Artist, type PlayHistory, type Track } from "./ipc";
import { DAY, HOUR, kept, saved } from "./saved";

/** The play history is asked for again after this long. */
export const HISTORY_FRESH_MS = 5 * 60_000;
/** Songs Spotify tells at most, and so the ones kept. */
const HISTORY = 50;
/** The top lists cover the last four weeks. */
const TOP_FRESH_MS = 12 * HOUR;

/** `full`: when all of it was last read. Songs a phone played offline can turn up late, further down. */
interface KeptHistory { full: number; plays: PlayHistory[] }

/** The plays since the newest known one, in front of the known ones; null if there may be a gap between. */
export function addPlays(known: PlayHistory[], since: PlayHistory[]): PlayHistory[] | null {
  if (since.length >= HISTORY) return null;
  const seen = new Set(since.map((h) => h.played_at));
  return [...since, ...known.filter((h) => !seen.has(h.played_at))].slice(0, HISTORY);
}

/** Home shelves' data, shared with their "Show all" pages, the queue's history tab and the library's order. */
export class HomeStore {
  history = $state.raw<PlayHistory[]>([]);
  topArtists = $state.raw<Artist[]>([]);
  topTracks = $state.raw<Track[]>([]);
  #recent: { at: number; value: Promise<PlayHistory[]> } | null = null;
  #known: KeptHistory | null = null;
  /** When each list was last asked for; 0 to ask again. */
  #artists = 0;
  #tracks = 0;

  /** Called whenever a page that shows this opens. What failed before is tried again. */
  load(): void {
    // Each shelf loads on its own; one that fails or comes back empty is simply left out.
    this.recentlyPlayed().catch(() => {});
    const now = Date.now();
    if (now - this.#artists > TOP_FRESH_MS) {
      this.#artists = now;
      kept("top artists", TOP_FRESH_MS, () => api.topArtists()).then((a) => { this.topArtists = a; }, () => { this.#artists = 0; });
    }
    if (now - this.#tracks > TOP_FRESH_MS) {
      this.#tracks = now;
      kept("top songs", TOP_FRESH_MS, () => api.topTracks()).then((t) => { this.topTracks = t; }, () => { this.#tracks = 0; });
    }
  }

  /** The last songs played; callers within a few minutes share one request. */
  recentlyPlayed(): Promise<PlayHistory[]> {
    if (this.#recent && Date.now() - this.#recent.at < HISTORY_FRESH_MS) return this.#recent.value;
    const mine = { at: Date.now(), value: this.#read() };
    this.#recent = mine;
    mine.value.catch(() => { if (this.#recent === mine) this.#recent = null; });
    return mine.value;
  }

  async #read(): Promise<PlayHistory[]> {
    const era = saved.begin();
    this.#known ??= (await saved.get<KeptHistory>("history"))?.value ?? null;
    const known = this.#known;
    if (known && !this.history.length) this.history = known.plays;
    const newest = Date.parse(known?.plays[0]?.played_at ?? "");
    let plays: PlayHistory[] | null = null;
    if (known && newest && Date.now() - known.full < DAY) plays = addPlays(known.plays, await api.recentlyPlayed(newest));
    const full = plays ? known!.full : Date.now();
    plays ??= await api.recentlyPlayed();
    if (!known || full !== known.full || plays[0]?.played_at !== known.plays[0]?.played_at) {
      this.#known = { full, plays };
      void saved.put("history", this.#known, era);
      this.history = plays;
    }
    return plays;
  }
}

export const home = new HomeStore();
