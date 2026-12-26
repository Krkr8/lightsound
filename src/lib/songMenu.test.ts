import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayerState, Track } from "./ipc";
import { nowPlayingSong, openSongMenu, trackMenu } from "./actions";
import { likes } from "./likes.svelte";
import { menu } from "./menu.svelte";

vi.mock("./ipc", () => ({ api: { libraryContains: async (uris: string[]) => uris.map((u) => u.endsWith("liked")) } }));

const track: Track = {
  id: "t1", name: "Harvey", uri: "spotify:track:t1", duration_ms: 211_000, explicit: false,
  artists: [{ id: "a1", name: "Her's", uri: "spotify:artist:a1" }],
  album: { id: "al1", name: "Invitation to Her's", uri: "spotify:album:al1", images: [] },
  is_playable: true, is_local: false,
};
const playing: PlayerState = {
  trackUri: track.uri, title: track.name, artists: [{ name: "Her's", uri: "spotify:artist:a1" }],
  album: "Invitation to Her's", albumUri: "spotify:album:al1", coverUrl: null, playing: true, positionMs: 0,
  durationMs: 211_000, volume: 0, shuffle: false, repeat: "off", updatedAtMs: 0, device: null, contextUri: null,
};
const labels = () => menu.items.map((i) => i.label);
const click = () => ({ clientX: 10, clientY: 20, preventDefault: vi.fn(), stopPropagation: vi.fn() });

beforeEach(() => menu.close());

describe("song menu", () => {
  it("opens at the pointer instead of the browser's own menu", () => {
    const e = click();
    openSongMenu(e as unknown as MouseEvent, track);
    expect(e.preventDefault).toHaveBeenCalled();
    expect(menu.current).toMatchObject({ x: 10, y: 20 });
    expect(labels()).toEqual(["Add to queue", "Add to playlist…", "Go to artist", "Go to album", "Save to your Liked Songs", "Copy link"]);
  });

  it("is the same for the song in the player as for that song in a list", () => {
    const song = nowPlayingSong(playing)!;
    expect(trackMenu(song).map((i) => [i.label, !!i.disabled])).toEqual(trackMenu(track).map((i) => [i.label, !!i.disabled]));
  });

  it("can't queue a local file that is playing", () => {
    const song = nowPlayingSong({ ...playing, trackUri: "spotify:local:a:b:c:1", artists: [{ name: "Me", uri: "" }], albumUri: null })!;
    expect(trackMenu(song).map((i) => [i.label, i.disabled])).toEqual([["Add to queue", true], ["Add to playlist…", true], ["Save to your Liked Songs", true], ["Copy link", true]]);
  });

  it("learns whether the song is liked while it is open", async () => {
    const liked = { ...track, uri: "spotify:track:liked" };
    openSongMenu(click() as unknown as MouseEvent, liked);
    expect(labels()).toContain("Save to your Liked Songs");
    await vi.waitFor(() => expect(likes.has(liked.uri)).toBe(true));
    expect(labels()).toContain("Remove from your Liked Songs");
  });

  it("works on several songs, with what the page adds", () => {
    const other = { ...track, uri: "spotify:track:t2" };
    openSongMenu(click() as unknown as MouseEvent, [track, other], () => [{ label: "Remove 2 songs from this playlist", action: () => {} }]);
    expect(labels()).toEqual(["Add 2 songs to queue", "Add to playlist…", "Save to your Liked Songs", "Remove 2 songs from this playlist", "Copy links"]);
    openSongMenu(click() as unknown as MouseEvent, Array.from({ length: 51 }, (_, i) => ({ ...track, uri: `spotify:track:x${i}` })));
    expect(menu.items[0]).toMatchObject({ label: "Add 51 songs to queue", disabled: true });
  });

  it("leaves the click alone when nothing is playing", () => {
    const e = click();
    openSongMenu(e as unknown as MouseEvent, nowPlayingSong({ ...playing, trackUri: null }));
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(menu.current).toBeNull();
  });
});
