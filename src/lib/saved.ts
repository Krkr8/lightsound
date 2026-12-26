import { OFFLINE } from "../../core/webapi";

/**
 * What Spotify answered last time, kept on this computer (IndexedDB) so pages open at once and
 * only what changed is downloaded again. It only ever saves work: when it can't be read or
 * written, everything loads from Spotify as before.
 */
export interface Kept<T> { at: number; value: T }

/** Raise this when the shape of anything kept changes; older entries are then ignored. */
const FORMAT = 3;
/** Entries kept; the ones written longest ago go first. */
const MOST = 200;
/** Entries over the limit before it tidies up. */
const SLACK = 20;

/** Spotify couldn't be reached at all, so an old answer beats none. */
export const isOffline = (e: unknown): boolean => String(e).includes(OFFLINE);

/** It may work in a moment: no connection, a limit, or trouble at Spotify. */
export const isTemporary = (e: unknown): boolean => isOffline(e) || /Spotify (is limiting requests|has a problem)/.test(String(e));

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

type Row = Kept<unknown> & { key: string; format: number };

const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });

class Saved {
  #db: Promise<IDBDatabase> | null = null;
  #off = false;
  /** Raised when everything is forgotten, so an answer still on its way isn't kept after that. */
  #era = 0;

  /** For the preview: made-up data must not come back in the next run. */
  off(): void {
    this.#off = true;
  }

  async #store(mode: IDBTransactionMode): Promise<IDBObjectStore | null> {
    if (this.#off || typeof indexedDB === "undefined") return null;
    this.#db ??= (() => {
      const open = indexedDB.open("lightsound", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("saved", { keyPath: "key" }).createIndex("at", "at");
      return done(open);
    })();
    return (await this.#db).transaction("saved", mode).objectStore("saved");
  }

  async get<T>(key: string): Promise<Kept<T> | null> {
    try {
      const store = await this.#store("readonly");
      const row = store && (await done<Row | undefined>(store.get(key)));
      return row?.format === FORMAT ? { at: row.at, value: row.value as T } : null;
    } catch {
      return null;
    }
  }

  /** `era`: from `begin`, taken before asking Spotify. */
  async put(key: string, value: unknown, era = this.#era): Promise<void> {
    if (era !== this.#era) return;
    try {
      const store = await this.#store("readwrite");
      if (!store) return;
      store.put({ key, at: Date.now(), format: FORMAT, value } satisfies Row);
      const count = await done(store.count());
      if (count <= MOST + SLACK) return;
      const old = await done(store.index("at").getAllKeys(null, count - MOST));
      for (const k of old) store.delete(k);
    } catch {
      // Full disk or a broken profile: it is asked for again next time.
    }
  }

  begin(): number {
    return this.#era;
  }

  /** Forgets everything (another account may sign in next). */
  async clear(): Promise<void> {
    this.#era++;
    try {
      const store = await this.#store("readwrite");
      if (store) await done(store.clear());
    } catch {
      // Nothing was kept.
    }
  }
}

export const saved = new Saved();

/** The kept answer while it is younger than `freshMs`, else a new one. An old one still beats "try again later". */
export async function kept<T>(key: string, freshMs: number, load: () => Promise<T>): Promise<T> {
  const old = await saved.get<T>(key);
  if (old && Date.now() - old.at < freshMs) return old.value;
  const era = saved.begin();
  try {
    const value = await load();
    void saved.put(key, value, era);
    return value;
  } catch (e) {
    if (old && isTemporary(e)) return old.value;
    throw e;
  }
}

/** Shows the kept answer at once and asks for the current one, which is shown only if it differs. */
export async function savedFirst<T>(key: string, load: () => Promise<T>, show: (value: T) => void): Promise<void> {
  const era = saved.begin();
  let current = false;
  const early = saved.get<T>(key).then((old) => {
    if (old && !current) show(old.value);
    return old;
  });
  const value = await load();
  current = true;
  const old = await early;
  if (old && JSON.stringify(old.value) === JSON.stringify(value)) return;
  show(value);
  void saved.put(key, value, era);
}

/**
 * Tells whether a list that only grows at the front has changed, from one request for its newest
 * item: anything added changes that item, anything removed changes the total.
 */
export const listMark = (total: number, newest: { added_at: string; uri: string } | undefined): string =>
  `${total} ${newest?.added_at ?? ""} ${newest?.uri ?? ""}`;
