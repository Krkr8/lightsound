import type { Paging } from "./ipc";
import { nextOffset } from "./collections";

/** Longer lists are kept on disk only as their first page. */
export const KEEP_WHOLE = 2000;

/** Coming back to a list (Back) within this time shows it as it was, without asking whether it changed. */
export const BACK_FRESH_MS = 5 * 60_000;

/**
 * For a list that only grows at the front (Liked Songs): its new first page, followed by the rest of
 * the list as it was before, if the numbers say that nothing there has changed.
 */
export function joinFront<T>(page: Paging<T>, old: T[], key: (item: T) => string): Paging<T> {
  const last = page.items.at(-1);
  if (!page.next || !last) return page;
  const at = old.findIndex((t) => key(t) === key(last));
  const rest = old.slice(at + 1);
  if (at < 0 || page.items.length + rest.length !== page.total) return page;
  return { ...page, items: [...page.items, ...rest], next: null };
}

export interface SongListSnapshot<T> { items: T[]; total: number | null; next: number | null; at: number }

/** A list Spotify hands out page by page (Liked Songs, a playlist). */
export class SongList<T> {
  // Raw: only ever replaced, and deep tracking of every song is slow on long lists.
  items = $state.raw<T[]>([]);
  total = $state<number | null>(null);
  loading = $state(false);
  /** Why the last page couldn't be loaded; asking again tries the same page. */
  error = $state<string | null>(null);
  #next = $state<number | null>(0);
  #at = 0;
  /** Raised when the list starts over: answers on their way then are for the old one. */
  #run = 0;
  #busy: Promise<boolean> | null = null;
  /** `load` until it is known whether the kept page still holds. */
  #held: Promise<unknown> | null = null;

  /** `onpage` runs after a page is in (from Spotify, not from disk). */
  constructor(private readonly load: (offset: number) => Promise<Paging<T>>, private readonly onpage: (page: Paging<T>) => void = () => {}) {}

  get complete(): boolean {
    return this.#next === null;
  }

  show(page: Paging<T>): void {
    this.items = page.offset === 0 ? page.items : [...this.items, ...page.items];
    this.total = page.total;
    this.#next = nextOffset(page);
    this.#at = Date.now();
  }

  /** Reads the list from the start; what is shown stays until the first page is here. */
  again(): void {
    this.#run++;
    this.#next = 0;
    this.#busy = null;
    this.#held = null;
    this.#all = null;
    this.loading = false;
    this.error = null;
  }

  /** Later pages wait for `check`, which finds out whether the page shown is still right (and calls `again` if not). */
  hold(check: Promise<unknown>): void {
    const mine = check.catch(() => {}).then(() => { if (this.#held === mine) this.#held = null; });
    this.#held = mine;
  }

  /** Loads the next page; false when there is none or it failed. */
  more(): Promise<boolean> {
    if (this.#busy) return this.#busy;
    if (this.complete) return Promise.resolve(false);
    const mine: Promise<boolean> = this.#page().finally(() => { if (this.#busy === mine) this.#busy = null; });
    return (this.#busy = mine);
  }

  async #page(): Promise<boolean> {
    const run = this.#run;
    this.loading = true;
    while (this.#held) await this.#held;
    if (run !== this.#run) return this.more();
    if (this.#next === null) {
      this.loading = false;
      return false;
    }
    try {
      const page = await this.load(this.#next);
      if (run !== this.#run) return false;
      this.show(page);
      this.error = null;
      this.onpage(page);
      return true;
    } catch (e) {
      if (run === this.#run) this.error = String(e).replace(/^Error: /, "");
      return false;
    } finally {
      if (run === this.#run) this.loading = false;
    }
  }

  /**
   * The list after a change made here, so it needn't be loaded again. Pages on their way are
   * dropped: their offsets are from before.
   */
  edit(items: T[]): void {
    const gone = this.items.length - items.length;
    const next = this.#next;
    this.again();
    this.#next = next && next - gone;
    this.items = items;
    if (this.total !== null) this.total -= gone;
  }

  #all: Promise<void> | null = null;
  /** Loads every page that is left. Stops at the first that fails, or when `wanted` says no. */
  all(wanted: () => boolean = () => true): Promise<void> {
    if (this.#all) return this.#all;
    const mine: Promise<void> = (async () => {
      while (!this.complete && wanted() && (await this.more()));
    })().finally(() => { if (this.#all === mine) this.#all = null; });
    return (this.#all = mine);
  }

  /** What to keep on disk: the whole list once it is here, unless it is very long. Null when that is not worth it now. */
  whole(): Paging<T> | null {
    if (!this.complete || this.items.length > KEEP_WHOLE) return null;
    return { items: this.items, total: this.total ?? this.items.length, offset: 0, limit: this.items.length, next: null };
  }

  snapshot(): SongListSnapshot<T> {
    return { items: this.items, total: this.total, next: this.#next, at: this.#at };
  }
  restore(s: SongListSnapshot<T>): void {
    this.again();
    this.items = s.items;
    this.total = s.total;
    this.#next = s.next;
    this.#at = s.at;
  }
}
