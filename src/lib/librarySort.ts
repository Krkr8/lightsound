import type { PlayHistory } from "./ipc";
import type { LibraryItem } from "./collections";

export type LibrarySort = "recents" | "added" | "alpha" | "creator";
export type LibraryView = "compact" | "list" | "grid";
export type LibraryPrefs = { sort: LibrarySort; view: LibraryView };

export const SORT_LABELS: Record<LibrarySort, string> = {
  recents: "Recents",
  added: "Recently added",
  alpha: "Alphabetical",
  creator: "Creator",
};

const KEY = "lightsound.library";
const SORTS = Object.keys(SORT_LABELS) as LibrarySort[];
const VIEWS: LibraryView[] = ["compact", "list", "grid"];
const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
const creatorOf = (i: LibraryItem) => i.subtitle.split(" • ").slice(1).join(" • ");

/** The library list in the chosen order. `recent` = context URIs played most recently first. */
export function sortLibrary(items: LibraryItem[], sort: LibrarySort, recent: string[] = []): LibraryItem[] {
  switch (sort) {
    case "added":
      return [...items];
    case "alpha":
      return [...items].sort((x, y) => collator.compare(x.name, y.name));
    case "creator":
      return [...items].sort((x, y) => collator.compare(creatorOf(x), creatorOf(y)) || collator.compare(x.name, y.name));
    case "recents": {
      const rank = new Map(recent.map((u, i) => [u, i]));
      const played = items.filter((i) => rank.has(i.uri)).sort((x, y) => rank.get(x.uri)! - rank.get(y.uri)!);
      return [...played, ...items.filter((i) => !rank.has(i.uri))];
    }
  }
}

export function searchLibrary(items: LibraryItem[], q: string): LibraryItem[] {
  const needle = q.trim().toLocaleLowerCase();
  if (!needle) return items;
  return items.filter((i) => i.name.toLocaleLowerCase().includes(needle) || i.subtitle.toLocaleLowerCase().includes(needle));
}

type Get = (k: string) => string | null;
type Set = (k: string, v: string) => void;
const safeGet: Get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet: Set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* session only */ } };

export function loadLibraryPrefs(get: Get = safeGet): LibraryPrefs {
  try {
    const v = JSON.parse(get(KEY) ?? "{}");
    return { sort: SORTS.includes(v.sort) ? v.sort : "recents", view: VIEWS.includes(v.view) ? v.view : "list" };
  } catch {
    return { sort: "recents", view: "list" };
  }
}

export function saveLibraryPrefs(p: LibraryPrefs, set: Set = safeSet): void {
  set(KEY, JSON.stringify(p));
}

/** Albums and artists of recently played songs, newest first, each once (for "Recents"). */
export function recentContextUris(history: PlayHistory[]): string[] {
  const out = new Set<string>();
  for (const { track } of history) {
    if (track.album?.uri) out.add(track.album.uri);
    for (const a of track.artists) if (a.uri) out.add(a.uri);
  }
  return [...out];
}
