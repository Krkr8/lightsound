import { APP_NAME } from "./app";
import type { AlbumRef, Artist, Image, Paging, PlayHistory, PlaylistSummary, SavedAlbum, SearchResults, Track } from "./ipc";
import { joinArtists } from "./format";

export type LibraryKind = "playlist" | "album" | "artist";
export type LibraryFilter = LibraryKind | null;
export interface LibraryItem {
  kind: LibraryKind;
  id: string;
  uri: string;
  name: string;
  subtitle: string;
  images: Image[];
}
export interface LibraryInput {
  playlists: PlaylistSummary[];
  albums: SavedAlbum[];
  artists: Artist[];
}

/**
 * One list for the library sidebar. With no chip selected, playlists, albums and artists are interleaved
 * (each keeps the order Spotify returned it in); with a chip selected only that kind is kept.
 */
export function mergeLibrary(input: LibraryInput, filter: LibraryFilter): LibraryItem[] {
  const lists: LibraryItem[][] = [];
  if (!filter || filter === "playlist")
    lists.push(input.playlists.map((p) => ({
      kind: "playlist", id: p.id, uri: p.uri, name: p.name, images: p.images,
      subtitle: `Playlist • ${p.owner.display_name ?? p.owner.id}`,
    })));
  if (!filter || filter === "album")
    lists.push(input.albums.map(({ album: a }) => ({
      kind: "album", id: a.id, uri: a.uri, name: a.name, images: a.images,
      subtitle: `Album • ${joinArtists(a.artists)}`,
    })));
  if (!filter || filter === "artist")
    lists.push(input.artists.map((a) => ({
      kind: "artist", id: a.id, uri: a.uri, name: a.name, images: a.images, subtitle: "Artist",
    })));
  const out: LibraryItem[] = [];
  const longest = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < longest; i++) for (const list of lists) if (i < list.length) out.push(list[i]);
  return out;
}

/** Albums of recently played songs, newest first, each once. */
export function recentAlbums(history: PlayHistory[], max = 10): (AlbumRef & { id: string; uri: string })[] {
  const seen = new Set<string>();
  const out: (AlbumRef & { id: string; uri: string })[] = [];
  for (const { track } of history) {
    const album = track.album;
    if (!album?.uri || !album.id || seen.has(album.uri)) continue;
    seen.add(album.uri);
    out.push(album as AlbumRef & { id: string; uri: string });
    if (out.length >= max) break;
  }
  return out;
}

/** Offset of the page after `page`, or null when there is none. */
export function nextOffset(page: Paging<unknown>): number | null {
  if (!page.next) return null;
  return page.offset + (page.limit || page.items.length);
}

/** Every item of a paged list: the first page says how many there are, then the rest load together. */
export async function allPages<T>(load: (offset: number) => Promise<Paging<T>>): Promise<T[]> {
  const first = await load(0);
  const size = first.limit || first.items.length;
  const rest: Promise<Paging<T>>[] = [];
  if (first.next && size > 0) for (let offset = size; offset < first.total; offset += size) rest.push(load(offset));
  return [first, ...(await Promise.all(rest))].flatMap((p) => p.items);
}

export type TopResult = { kind: "artist"; artist: Artist } | { kind: "track"; track: Track };

/** Search "Top result": an artist whose name is the query, else the first song, else the first artist. */
export function pickTopResult(results: SearchResults, q: string): TopResult | null {
  const artists = results.artists?.items ?? [];
  const tracks = results.tracks?.items ?? [];
  const needle = q.trim().toLowerCase();
  const exact = artists.find((a) => a.name.toLowerCase() === needle);
  if (exact) return { kind: "artist", artist: exact };
  if (tracks[0]) return { kind: "track", track: tracks[0] };
  if (artists[0]) return { kind: "artist", artist: artists[0] };
  return null;
}

/** This computer's Connect device: the custom name if one is set, else "<APP_NAME>". "<APP_NAME> on
 * <hostname>" is the name 0.x's librespot engine used; it still counts so an old entry is recognised. */
export function isOwnDevice(name: string, custom?: string | null): boolean {
  if (custom) return name === custom;
  return name === APP_NAME || name.startsWith(`${APP_NAME} on `);
}

/** Longest device name the core accepts (settings::MAX_DEVICE_NAME). */
export const MAX_DEVICE_NAME = 64;

/** True when the scroller is within `margin` px of its end (also when it can't scroll at all). */
export function nearBottom(el: { scrollTop: number; clientHeight: number; scrollHeight: number }, margin = 800): boolean {
  return el.scrollTop + el.clientHeight > el.scrollHeight - margin;
}

/** Name for a new playlist, as Spotify picks it: "My Playlist #N" after the highest N in use. */
export function nextPlaylistName(names: string[]): string {
  const used = names.map((n) => /^My Playlist #(\d+)$/.exec(n)?.[1]).filter(Boolean).map(Number);
  return `My Playlist #${Math.max(0, ...used) + 1}`;
}
