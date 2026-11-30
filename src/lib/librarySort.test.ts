import { describe, expect, it } from "vitest";
import { sortLibrary, searchLibrary, loadLibraryPrefs, saveLibraryPrefs } from "./librarySort";
import type { LibraryItem } from "./collections";

const item = (name: string, subtitle: string, uri = `spotify:playlist:${name}`): LibraryItem =>
  ({ kind: "playlist", id: name, uri, name, subtitle, images: [] });
const a = item("beta", "Playlist • Zed");
const b = item("Alpha", "Playlist • Mia");
const c = item("gamma", "Album • Abe", "spotify:album:g");

describe("sortLibrary", () => {
  it("recents puts recently played contexts first, in play order, then the rest as listed", () => {
    expect(sortLibrary([a, b, c], "recents", ["spotify:album:g", "spotify:playlist:Alpha"]).map((i) => i.name))
      .toEqual(["gamma", "Alpha", "beta"]);
  });
  it("added keeps the order Spotify returned", () => {
    expect(sortLibrary([a, b, c], "added").map((i) => i.name)).toEqual(["beta", "Alpha", "gamma"]);
  });
  it("alpha ignores case", () => {
    expect(sortLibrary([a, b, c], "alpha").map((i) => i.name)).toEqual(["Alpha", "beta", "gamma"]);
  });
  it("creator sorts by the name after the bullet, then by title", () => {
    expect(sortLibrary([a, b, c], "creator").map((i) => i.name)).toEqual(["gamma", "Alpha", "beta"]);
  });
});

describe("searchLibrary", () => {
  it("matches name or subtitle, case-insensitively", () => {
    expect(searchLibrary([a, b, c], "MIA").map((i) => i.name)).toEqual(["Alpha"]);
    expect(searchLibrary([a, b, c], "gam").map((i) => i.name)).toEqual(["gamma"]);
  });
  it("returns everything for a blank query", () => {
    expect(searchLibrary([a, b, c], "  ")).toHaveLength(3);
  });
});

describe("library prefs", () => {
  it("falls back to recents + list when storage is empty or broken", () => {
    const store = new Map<string, string>([["lightsound.library", "{not json"]]);
    expect(loadLibraryPrefs((k) => store.get(k) ?? null)).toEqual({ sort: "recents", view: "list" });
  });
  it("round-trips a saved choice", () => {
    const store = new Map<string, string>();
    saveLibraryPrefs({ sort: "alpha", view: "grid" }, (k, v) => store.set(k, v));
    expect(loadLibraryPrefs((k) => store.get(k) ?? null)).toEqual({ sort: "alpha", view: "grid" });
  });
});

import { recentContextUris } from "./librarySort";
describe("recentContextUris", () => {
  it("lists each played album and artist once, newest first", () => {
    const h = (album: string, artist: string) => ({
      played_at: "", track: { album: { uri: album }, artists: [{ uri: artist }] },
    });
    expect(recentContextUris([h("al:1", "ar:1"), h("al:2", "ar:1"), h("al:1", "ar:2")] as never)).toEqual(
      ["al:1", "ar:1", "al:2", "ar:2"],
    );
  });
});
