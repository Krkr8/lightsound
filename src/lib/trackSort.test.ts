import { describe, expect, it } from "vitest";
import { sortTracks, filterTracks } from "./trackSort";
import type { Track } from "./ipc";

const t = (name: string, artist: string, album: string, ms: number): Track =>
  ({ id: name, name, uri: `spotify:track:${name}`, duration_ms: ms, explicit: false,
     artists: [{ id: artist, name: artist, uri: null }], album: { id: album, name: album, uri: null, images: [] } }) as unknown as Track;
const rows = [
  { track: t("b", "Zed", "Moon", 200), added: "2026-01-03" },
  { track: t("a", "Abe", "Sun", 100), added: "2026-01-01" },
  { track: t("C", "Mia", "Air", 300), added: "2026-01-02" },
];
const names = (r: typeof rows) => r.map((x) => x.track.name);

describe("sortTracks", () => {
  it("custom keeps the playlist order", () => expect(names(sortTracks(rows, "custom"))).toEqual(["b", "a", "C"]));
  it("title ignores case", () => expect(names(sortTracks(rows, "title"))).toEqual(["a", "b", "C"]));
  it("artist", () => expect(names(sortTracks(rows, "artist"))).toEqual(["a", "C", "b"]));
  it("album", () => expect(names(sortTracks(rows, "album"))).toEqual(["C", "b", "a"]));
  it("date added is newest first", () => expect(names(sortTracks(rows, "added"))).toEqual(["b", "C", "a"]));
  it("duration is shortest first", () => expect(names(sortTracks(rows, "duration"))).toEqual(["a", "b", "C"]));
});

describe("filterTracks", () => {
  it("matches title, artist or album", () => {
    expect(names(filterTracks(rows, "mia"))).toEqual(["C"]);
    expect(names(filterTracks(rows, "moon"))).toEqual(["b"]);
    expect(filterTracks(rows, " ")).toHaveLength(3);
  });
});
