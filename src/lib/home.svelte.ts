import { api, type Artist, type PlayHistory, type Track } from "./ipc";

/** The play history is asked for again after this long; the top lists change too slowly to matter. */
export const HISTORY_FRESH_MS = 5 * 60_000;

/** Home shelves' data, shared with their "Show all" pages, the queue's history tab and the library's order. */
export class HomeStore {
  history = $state.raw<PlayHistory[]>([]);
  topArtists = $state.raw<Artist[]>([]);
  topTracks = $state.raw<Track[]>([]);
  #recent: { at: number; value: Promise<PlayHistory[]> } | null = null;
  /** Loaded or on its way. */
  #artists = false;
  #tracks = false;

  /** Called whenever a page that shows this opens. What failed before is tried again. */
  load(): void {
    // Each shelf loads on its own; one that fails or comes back empty is simply left out.
    this.recentlyPlayed().catch(() => {});
    if (!this.#artists) {
      this.#artists = true;
      api.topArtists().then((a) => { this.topArtists = a; }, () => { this.#artists = false; });
    }
    if (!this.#tracks) {
      this.#tracks = true;
      api.topTracks().then((t) => { this.topTracks = t; }, () => { this.#tracks = false; });
    }
  }

  /** The last songs played; callers within a few minutes share one request. */
  recentlyPlayed(): Promise<PlayHistory[]> {
    if (this.#recent && Date.now() - this.#recent.at < HISTORY_FRESH_MS) return this.#recent.value;
    const mine = { at: Date.now(), value: api.recentlyPlayed() };
    this.#recent = mine;
    mine.value.then((h) => { this.history = h; }, () => { if (this.#recent === mine) this.#recent = null; });
    return mine.value;
  }
}

export const home = new HomeStore();
