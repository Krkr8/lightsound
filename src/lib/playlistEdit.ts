import type { PlaylistTrack } from "./ipc";
import type { SongList } from "./songList.svelte";
import { moveItem } from "./reorder";

/** The songs without these, with their places as Spotify counts them after that. */
export function without(songs: PlaylistTrack[], uris: ReadonlySet<string>): PlaylistTrack[] {
  let gone = 0;
  return songs.flatMap((t) => {
    if (uris.has(t.uri)) { gone++; return []; }
    return [gone ? { ...t, position: t.position - gone } : t];
  });
}

/** The song at row `from` moved to row `to`, and what to tell Spotify: it also counts entries that aren't shown. */
export function moved(songs: PlaylistTrack[], from: number, to: number): { songs: PlaylistTrack[]; from: number; to: number } {
  const a = songs[from].position;
  const b = songs[to].position;
  const place = (p: number) => (p === a ? b : a < p && p <= b ? p - 1 : b <= p && p < a ? p + 1 : p);
  return { songs: moveItem(songs, from, to).map((t) => (place(t.position) === t.position ? t : { ...t, position: place(t.position) })), from: a, to: b };
}

export interface PlaylistEditDeps {
  id: string;
  list: Pick<SongList<PlaylistTrack>, "items" | "edit">;
  api: {
    removeFromPlaylist(id: string, uris: string[], snapshotId: string | null): Promise<string | null>;
    moveInPlaylist(id: string, from: number, to: number, snapshotId: string | null): Promise<string | null>;
  };
  /** The version of the playlist that `list` shows. */
  snapshot(): string | null;
  /** The playlist is at this version now (null: not known), and `list` shows it. */
  changed(snapshot: string | null): void;
  /** Reads the list from Spotify again: a change didn't go through. */
  reload(): void;
}

/** Changes to an own playlist. They show at once and are sent one after the other, each from the version before it. */
export class PlaylistEdit {
  #last: Promise<unknown> = Promise.resolve();
  /** Raised when a change fails: the ones after it were made on a list that never was. */
  #run = 0;
  #waiting = 0;
  #snapshot: string | null = null;

  constructor(private readonly d: PlaylistEditDeps) {}

  /** Takes out every copy of these songs. */
  remove(uris: string[]): Promise<void> {
    return this.#send(without(this.d.list.items, new Set(uris)), (snapshot) => this.d.api.removeFromPlaylist(this.d.id, uris, snapshot));
  }
  /** Row numbers, as shown. */
  move(from: number, to: number): Promise<void> {
    if (from === to) return Promise.resolve();
    const m = moved(this.d.list.items, from, to);
    return this.#send(m.songs, (snapshot) => this.d.api.moveInPlaylist(this.d.id, m.from, m.to, snapshot));
  }

  #send(songs: PlaylistTrack[], ask: (snapshot: string | null) => Promise<string | null>): Promise<void> {
    if (!this.#waiting) this.#snapshot = this.d.snapshot();
    this.#waiting++;
    this.d.list.edit(songs);
    const run = this.#run;
    const mine = this.#last.then(async () => {
      if (run !== this.#run) return;
      try {
        this.#snapshot = await ask(this.#snapshot);
        if (this.#waiting === 1) this.d.changed(this.#snapshot);
      } catch (e) {
        this.#run++;
        this.d.reload();
        throw e;
      }
    }).finally(() => { this.#waiting--; });
    this.#last = mine.catch(() => {});
    return mine;
  }
}
