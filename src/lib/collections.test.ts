import { describe, expect, it } from "vitest";
import { allPages, isOwnDevice, mergeLibrary, nearBottom, nextOffset, pickTopResult, recentAlbums } from "./collections";
import type { AlbumSummary, Artist, PlayHistory, PlaylistSummary, SavedAlbum, SearchResults, Track } from "./ipc";

const pl = (id: string): PlaylistSummary => ({
  id, name: `Playlist ${id}`, uri: `spotify:playlist:${id}`, images: [],
  owner: { id: "me", display_name: "Sam", uri: null }, description: null, items: { total: 3 },
});
const albumSummary = (id: string): AlbumSummary => ({
  id, name: `Album ${id}`, uri: `spotify:album:${id}`, images: [],
  artists: [{ id: "a", name: "Ivo Lark", uri: "spotify:artist:a" }], release_date: "2026-01-01", album_type: "album", total_tracks: 9,
});
const al = (id: string): SavedAlbum => ({ added_at: "2026-11-01T00:00:00Z", album: albumSummary(id) });
const ar = (id: string): Artist => ({ id, name: `Artist ${id}`, uri: `spotify:artist:${id}`, images: [], genres: [] });
const track = (id: string, albumId: string | null, artist = "Marlow Fen"): Track => ({
  id, name: `Song ${id}`, uri: `spotify:track:${id}`, duration_ms: 1000, explicit: false,
  artists: [{ id: "m", name: artist, uri: "spotify:artist:m" }],
  album: albumId ? { id: albumId, name: `Album ${albumId}`, uri: `spotify:album:${albumId}`, images: [] } : null,
  is_playable: true, is_local: false,
});

describe("mergeLibrary", () => {
  const input = { playlists: [pl("p1"), pl("p2"), pl("p3")], albums: [al("a1")], artists: [ar("r1"), ar("r2")] };

  it("interleaves all kinds when no chip is selected, keeping each list's order", () => {
    expect(mergeLibrary(input, null).map((i) => i.id)).toEqual(["p1", "a1", "r1", "p2", "r2", "p3"]);
  });

  it("keeps only the selected kind", () => {
    expect(mergeLibrary(input, "playlist").map((i) => i.id)).toEqual(["p1", "p2", "p3"]);
    expect(mergeLibrary(input, "album").map((i) => i.id)).toEqual(["a1"]);
    expect(mergeLibrary(input, "artist").map((i) => i.id)).toEqual(["r1", "r2"]);
  });

  it("builds subtitles and kinds", () => {
    const [p, a, r] = mergeLibrary(input, null);
    expect(p).toMatchObject({ kind: "playlist", subtitle: "Playlist • Sam", uri: "spotify:playlist:p1" });
    expect(a).toMatchObject({ kind: "album", subtitle: "Album • Ivo Lark" });
    expect(r).toMatchObject({ kind: "artist", subtitle: "Artist", name: "Artist r1" });
  });

  it("returns an empty list for an empty library", () => {
    expect(mergeLibrary({ playlists: [], albums: [], artists: [] }, null)).toEqual([]);
  });
});

describe("recentAlbums", () => {
  it("keeps the first play of each album in order and skips tracks without an album", () => {
    const history: PlayHistory[] = [
      { track: track("1", "x"), played_at: "3" },
      { track: track("2", "y"), played_at: "2" },
      { track: track("3", "x"), played_at: "1" },
      { track: track("4", null), played_at: "0" },
    ];
    expect(recentAlbums(history).map((a) => a.id)).toEqual(["x", "y"]);
  });

  it("limits the count", () => {
    const history = ["a", "b", "c"].map((id) => ({ track: track(id, id), played_at: "" }));
    expect(recentAlbums(history, 2).map((a) => a.id)).toEqual(["a", "b"]);
  });
});

describe("nextOffset", () => {
  it("returns the next page offset or null at the end", () => {
    expect(nextOffset({ items: [1, 2], total: 120, offset: 50, limit: 50, next: "url" })).toBe(100);
    expect(nextOffset({ items: [1], total: 51, offset: 50, limit: 50, next: null })).toBeNull();
  });
  it("falls back to the item count when the limit is missing", () => {
    expect(nextOffset({ items: [1, 2, 3], total: 9, offset: 0, limit: 0, next: "url" })).toBe(3);
  });
});

describe("pickTopResult", () => {
  const results = (tracks: Track[], artists: Artist[]): SearchResults => ({
    tracks: { items: tracks, total: tracks.length, offset: 0, limit: 10, next: null },
    artists: { items: artists, total: artists.length, offset: 0, limit: 10, next: null },
    albums: null,
    playlists: null,
  });

  it("prefers an artist whose name matches the query", () => {
    expect(pickTopResult(results([track("1", "x")], [ar("r1")]), " artist R1 ")).toEqual({ kind: "artist", artist: ar("r1") });
  });
  it("falls back to the first song, then the first artist", () => {
    expect(pickTopResult(results([track("1", "x")], [ar("r1")]), "song")).toMatchObject({ kind: "track" });
    expect(pickTopResult(results([], [ar("r1")]), "zzz")).toMatchObject({ kind: "artist" });
    expect(pickTopResult(results([], []), "zzz")).toBeNull();
  });
});

describe("isOwnDevice", () => {
  it("recognises this app's Connect device by name", () => {
    expect(isOwnDevice("LightSound on fedora")).toBe(true);
    expect(isOwnDevice("LightSound")).toBe(true);
    expect(isOwnDevice("LightSounds")).toBe(false);
    expect(isOwnDevice("Kitchen speaker")).toBe(false);
  });
  it("uses the custom name when there is one", () => {
    expect(isOwnDevice("Desk", "Desk")).toBe(true);
    expect(isOwnDevice("LightSound", "Desk")).toBe(false);
    expect(isOwnDevice("LightSound", null)).toBe(true);
  });
});

it("nearBottom when the user scrolled close to the end", () => {
  expect(nearBottom({ scrollTop: 4300, clientHeight: 600, scrollHeight: 5600 })).toBe(true);
  expect(nearBottom({ scrollTop: 0, clientHeight: 600, scrollHeight: 5600 })).toBe(false);
});

it("nearBottom when the list is too short to scroll", () => {
  expect(nearBottom({ scrollTop: 0, clientHeight: 700, scrollHeight: 900 })).toBe(true);
});

import { nextPlaylistName } from "./collections";
describe("nextPlaylistName", () => {
  it("numbers after the highest existing 'My Playlist #N'", () => {
    expect(nextPlaylistName(["My Playlist #1", "Road trip", "My Playlist #2"])).toBe("My Playlist #3");
  });
  it("starts at #1", () => {
    expect(nextPlaylistName([])).toBe("My Playlist #1");
  });
  it("skips past gaps instead of reusing them", () => {
    expect(nextPlaylistName(["My Playlist #4"])).toBe("My Playlist #5");
  });
});

describe("allPages", () => {
  const pager = (total: number, limit = 50) => {
    const offsets: number[] = [];
    const load = async (offset: number) => {
      offsets.push(offset);
      const items = Array.from({ length: Math.min(limit, total - offset) }, (_, i) => offset + i);
      return { items, total, offset, limit, next: offset + limit < total ? "n" : null };
    };
    return { load, offsets };
  };
  it("returns every item in order", async () => {
    const { load, offsets } = pager(120);
    expect(await allPages(load)).toEqual(Array.from({ length: 120 }, (_, i) => i));
    expect(offsets).toEqual([0, 50, 100]);
  });
  it("makes one request for a short or empty list", async () => {
    for (const n of [0, 50]) {
      const { load, offsets } = pager(n);
      expect(await allPages(load)).toHaveLength(n);
      expect(offsets).toEqual([0]);
    }
  });
});
