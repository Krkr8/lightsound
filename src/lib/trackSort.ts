import type { Track } from "./ipc";

export type TrackSort = "custom" | "title" | "artist" | "album" | "added" | "duration";
export type TrackView = "list" | "compact";
export type TrackRow = { track: Track; added?: string };

export const TRACK_SORT_LABELS: Record<TrackSort, string> = {
  custom: "Custom order",
  title: "Title",
  artist: "Artist",
  album: "Album",
  added: "Recently added",
  duration: "Duration",
};

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
const by = (key: (r: TrackRow) => string) => (a: TrackRow, b: TrackRow) => collator.compare(key(a), key(b));

/** A playlist's rows in the order picked in its sort menu (stable for ties). */
export function sortTracks<R extends TrackRow>(rows: R[], sort: TrackSort): R[] {
  const out = [...rows];
  switch (sort) {
    case "custom": return out;
    case "title": return out.sort(by((r) => r.track.name));
    case "artist": return out.sort(by((r) => r.track.artists[0]?.name ?? ""));
    case "album": return out.sort(by((r) => r.track.album?.name ?? ""));
    case "added": return out.sort((a, b) => (b.added ?? "").localeCompare(a.added ?? ""));
    case "duration": return out.sort((a, b) => a.track.duration_ms - b.track.duration_ms);
  }
}

/** "Search in playlist": title, artists or album contain the text. */
export function filterTracks<R extends TrackRow>(rows: R[], q: string): R[] {
  const needle = q.trim().toLocaleLowerCase();
  if (!needle) return rows;
  return rows.filter(({ track: t }) =>
    [t.name, t.album?.name ?? "", ...t.artists.map((a) => a.name)].some((s) => s.toLocaleLowerCase().includes(needle)));
}
