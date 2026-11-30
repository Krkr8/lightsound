import { api, type Artist, type PlayHistory, type Track } from "./ipc";

/** Home shelves' data, loaded once and shared with their "Show all" pages. */
class HomeStore {
  history = $state<PlayHistory[]>([]);
  topArtists = $state<Artist[]>([]);
  topTracks = $state<Track[]>([]);
  #loaded = false;

  load(): void {
    if (this.#loaded) return;
    this.#loaded = true;
    // Each shelf loads on its own; one that fails or comes back empty is simply left out.
    api.recentlyPlayed().then((h) => { this.history = h; }, () => {});
    api.topArtists().then((a) => { this.topArtists = a; }, () => {});
    api.topTracks().then((t) => { this.topTracks = t; }, () => {});
  }
}

export const home = new HomeStore();
