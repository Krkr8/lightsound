import { SvelteMap } from "svelte/reactivity";
import { api } from "./ipc";
import { saved } from "./saved";

const SONG = "spotify:track:";
/** Hearts kept for the next start, the ones learned last. */
const HEARTS = 4000;
const KEEP_AFTER_MS = 2000;
interface KeptHearts { mark: string; songs: [uri: string, saved: boolean][] }

/**
 * Which URIs (songs, albums, artists, playlists) are in the user's library.
 * Components call `ensure` for what they show; checks from the same tick go out as one request
 * (the backend splits it into chunks of 40).
 */
export class LikesStore {
  #saved = new SvelteMap<string, boolean>();
  #queued = new Set<string>();
  #inFlight = new Set<string>();
  #scheduled = false;
  /** Liked Songs' mark (saved.ts) that the hearts known here belong to; null once that is unsure. */
  #mark: string | null = null;
  #keeping: ReturnType<typeof setTimeout> | undefined;

  /** Liked Songs is as `mark` says. If it was the same when hearts were last kept, those still hold. */
  async trust(mark: string): Promise<void> {
    if (this.#mark !== null || [...this.#saved.keys()].some((u) => u.startsWith(SONG))) {
      if (this.#mark !== mark) this.#mark = null;
      return;
    }
    this.#mark = mark;
    const old = (await saved.get<KeptHearts>("hearts"))?.value;
    if (old?.mark === mark) for (const [u, s] of old.songs) if (!this.#saved.has(u)) this.#saved.set(u, s);
  }
  /** Something was liked or removed here: the mark is another one now. */
  distrust(): void {
    this.#mark = null;
  }
  #keep(): void {
    if (this.#mark === null) return;
    clearTimeout(this.#keeping);
    this.#keeping = setTimeout(() => {
      const songs = [...this.#saved].filter(([u]) => u.startsWith(SONG)).slice(-HEARTS);
      if (this.#mark !== null) void saved.put("hearts", { mark: this.#mark, songs } satisfies KeptHearts);
    }, KEEP_AFTER_MS);
  }

  known(uri: string): boolean {
    return this.#saved.has(uri);
  }
  has(uri: string): boolean {
    return this.#saved.get(uri) === true;
  }

  mark(uris: string[], isSaved: boolean): void {
    for (const u of uris) this.#saved.set(u, isSaved);
    this.#keep();
  }
  /** These may have changed elsewhere: ask again when they are shown. */
  forget(uris: string[]): void {
    for (const u of uris) this.#saved.delete(u);
  }

  ensure(uris: string[]): void {
    for (const u of uris) {
      if (!u || this.#saved.has(u) || this.#inFlight.has(u)) continue;
      this.#queued.add(u);
    }
    if (this.#queued.size === 0 || this.#scheduled) return;
    this.#scheduled = true;
    setTimeout(() => this.#flush(), 0);
  }

  #flush(): void {
    this.#scheduled = false;
    const uris = [...this.#queued];
    this.#queued.clear();
    if (uris.length === 0) return;
    uris.forEach((u) => this.#inFlight.add(u));
    api
      .libraryContains(uris, { automatic: true })
      .then((flags) => {
        uris.forEach((u, i) => { if (!this.#saved.has(u)) this.#saved.set(u, flags[i] === true); });
        this.#keep();
      })
      .catch(() => {})
      .finally(() => uris.forEach((u) => this.#inFlight.delete(u)));
  }

  /** Saves or removes several songs at once, like `toggle`. Returns how many that changed. */
  async set(uris: string[], isSaved: boolean): Promise<number> {
    const before = uris.map((u) => [u, this.#saved.get(u)] as const).filter(([, was]) => was !== isSaved);
    if (!before.length) return 0;
    const changed = before.map(([u]) => u);
    this.mark(changed, isSaved);
    try {
      await (isSaved ? api.saveToLibrary(changed) : api.removeFromLibrary(changed));
      return changed.length;
    } catch (e) {
      for (const [u, was] of before) if (was === undefined) this.#saved.delete(u); else this.#saved.set(u, was);
      throw e;
    }
  }

  /** Saves or removes `uri`, updating the UI first and undoing that if the request fails. */
  async toggle(uri: string): Promise<boolean> {
    const next = !this.has(uri);
    this.#saved.set(uri, next);
    try {
      await (next ? api.saveToLibrary([uri]) : api.removeFromLibrary([uri]));
      return next;
    } catch (e) {
      this.#saved.set(uri, !next);
      throw e;
    }
  }
}

export const likes = new LikesStore();
