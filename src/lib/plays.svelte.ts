import { SvelteMap } from "svelte/reactivity";
import { api, type Track } from "./ipc";
import { formatCount } from "./format";

/**
 * Total plays per song URI. Components call `ensure` for the songs they show; songs asked for in
 * the same tick go out as one request. Without the optional details sign-in nothing is known and
 * the interface leaves the numbers out.
 */
export class PlaysStore {
  /** null: Spotify shows no count for this song. */
  #counts = new SvelteMap<string, number | null>();
  #queued = new Set<string>();
  #inFlight = new Set<string>();

  get(uri: string | null | undefined): number | null {
    return (uri && this.#counts.get(uri)) || null;
  }

  /** The song list's "Plays" column, or undefined while there is nothing to show in it. */
  column(tracks: Track[]): ((t: Track) => string) | undefined {
    if (!tracks.some((t) => this.get(t.uri) !== null)) return undefined;
    return (t) => {
      const n = this.get(t.uri);
      return n === null ? "" : formatCount(n);
    };
  }

  ensure(uris: string[]): void {
    const idle = this.#queued.size === 0;
    for (const u of uris) if (u.startsWith("spotify:track:") && !this.#counts.has(u) && !this.#inFlight.has(u)) this.#queued.add(u);
    if (idle && this.#queued.size > 0) setTimeout(() => this.#flush(), 0);
  }

  #flush(): void {
    const uris = [...this.#queued];
    this.#queued.clear();
    for (const u of uris) this.#inFlight.add(u);
    api
      .trackPlays(uris)
      .then((counts) => uris.forEach((u, i) => this.#counts.set(u, counts[i] ?? null)))
      .catch(() => {}) // not signed in or offline: asked again next time
      .finally(() => uris.forEach((u) => this.#inFlight.delete(u)));
  }
}

export const plays = new PlaysStore();
