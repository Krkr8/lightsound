import { afterEach, describe, expect, it } from "vitest";
import { LIKED } from "../../core/models";
import { library } from "./library.svelte";
import { contextName, rememberName } from "./nowFrom";
import type { PlaylistSummary } from "./ipc";

const song = { album: "Low Tide Radio", albumUri: "spotify:album:al0", artists: [{ name: "Marlow Fen", uri: "spotify:artist:ar0" }] };
const from = (contextUri: string | null) => contextName({ ...song, contextUri });

describe("contextName", () => {
  afterEach(() => { library.playlists = []; });

  it("names Liked Songs, the song's album and its artist without looking anything up", () => {
    expect([from(LIKED), from("spotify:album:al0"), from("spotify:artist:ar0")]).toEqual(["Liked Songs", "Low Tide Radio", "Marlow Fen"]);
  });
  it("names playlists of the library and pages that were open", () => {
    expect(from("spotify:playlist:pl0")).toBeNull();
    library.playlists = [{ uri: "spotify:playlist:pl0", name: "Night drive" } as PlaylistSummary];
    expect(from("spotify:playlist:pl0")).toBe("Night drive");
    expect(from("spotify:album:al9")).toBeNull();
    rememberName("spotify:album:al9", "Cold Brass");
    expect(from("spotify:album:al9")).toBe("Cold Brass");
  });
  it("says nothing when it isn't known", () => {
    expect(from(null)).toBeNull();
  });
});
