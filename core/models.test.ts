import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as m from "./models";

const fx = (name: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));

describe("models", () => {
  it("parses me", () => {
    const me = m.userProfile(fx("me.json"));
    expect(me.display_name).toBe("Test User");
    expect(me.images).toHaveLength(1);
  });
  it("parses my playlists", () => {
    const p = m.paging(fx("my_playlists.json"), m.playlistSummary);
    expect(p.items[0].name).toBe("Night drive");
    expect(p.items[0].owner.display_name).toBe("Test User");
    expect(p.items[0].items?.total).toBe(12);
  });
  it("parses the 2026 playlist", () => {
    const p = m.playlist(fx("playlist.json"));
    const t = m.playlistItemTrack(p.items!.items[0], 0)!;
    expect(t.name).toBe("Harbor Lights");
    expect(t.album!.name).toBe("Low Tide Radio");
  });
  it("playlist items skip null and keep episodes", () => {
    const p = m.paging(fx("playlist_items.json"), m.playlistItem);
    const tracks = p.items.map((x, i) => m.playlistItemTrack(x, i)).filter((t) => t !== null);
    expect(tracks.map((t) => t!.name)).toContain("Some episode");
    expect(tracks).toHaveLength(3);
    expect(tracks[0]!.explicit).toBe(true);
  });
  it("a local track has no id", () => {
    const p = m.paging(fx("playlist_items.json"), m.playlistItem);
    const local = m.playlistItemTrack(p.items[3], 1)!;
    expect(m.playlistItemTrack(p.items[0], 7)).toMatchObject({ added_at: p.items[0].added_at, position: 7 });
    expect(local.is_local).toBe(true);
    expect(local.id).toBeNull();
    expect(local.artists[0].uri).toBeNull();
  });
  it("parses an album with tracks", () => {
    const a = m.album(fx("album.json"));
    expect(a.name).toBe("Low Tide Radio");
    expect(a.album_type).toBe("album");
    expect(a.copyrights[0].text).toBe("2024 Marlow Fen");
    expect(a.tracks!.items).toHaveLength(2);
  });
  it("an episode names its podcast where a song has artist and album", () => {
    const image = (url: string) => ({ url, width: 640, height: 640 });
    const raw = { type: "episode", id: "e1", name: "Ep", uri: "spotify:episode:e1", duration_ms: 9, images: [image("ep")], show: { name: "The Quiet Room", uri: "spotify:show:s", images: [image("show")] } };
    expect(m.trackFromValue(raw)).toMatchObject({
      id: "e1", name: "Ep", uri: "spotify:episode:e1", duration_ms: 9,
      artists: [{ name: "The Quiet Room", uri: null }], album: { name: "The Quiet Room", uri: null, images: [image("ep")] },
    });
    expect(m.trackFromValue({ ...raw, images: undefined })!.album!.images).toEqual([image("show")]);
    expect(m.trackFromValue({ ...raw, type: "chapter" })).toBeNull();
    const playing = m.toPlayerState(m.currentPlayback({ device: { id: "p", name: "Phone", is_active: true }, is_playing: true, item: raw, context: { uri: "spotify:show:s" } }), 1);
    expect(playing).toMatchObject({ title: "Ep", artists: [{ name: "The Quiet Room", uri: "" }], albumUri: null, coverUrl: "ep", contextUri: null });
  });
  it("queue drops nulls and keeps episodes", () => {
    const q = m.queue(fx("queue.json"));
    expect(q.currently_playing!.name).toBe("Harbor Lights");
    expect(q.queue.map((t) => t.name)).toEqual(["Slow Weather", "Ep"]);
  });
  it("search drops null playlists", () => {
    const s = m.searchResults(fx("search.json"));
    expect(s.playlists!.items).toHaveLength(1);
    expect(s.tracks!.items).toHaveLength(1);
    expect(s.artists).toBeNull();
  });
  it("followed artists carry the cursor", () => {
    const f = m.followedArtists(fx("followed.json"));
    expect(f.total).toBe(7);
    expect(f.next_after).toBe("a1");
    expect(f.items[0].genres).toEqual(["ambient"]);
  });
  it("device keeps its type field", () => {
    const d = m.device({ id: "d1", name: "Desk", type: "Computer", is_active: true, volume_percent: 50 });
    expect(d.type).toBe("Computer");
    expect(JSON.parse(JSON.stringify(d)).type).toBe("Computer");
  });
  it("accepts the pre-2026 `tracks` key on playlists", () => {
    expect(m.playlistSummary({ id: "p", tracks: { total: 3 } }).items?.total).toBe(3);
  });
  it("current playback maps to a remote player state", () => {
    const s = m.toPlayerState(m.currentPlayback(fx("current_playback.json")), 1234);
    expect(s.device).toBe("Pixel 7");
    expect(s.title).toBe("Harbor Lights");
    expect(s.artists[0].uri).toBe("spotify:artist:a1");
    expect(s.coverUrl).toBe("big");
    expect(s.albumUri).toBe("spotify:album:al1");
    expect(s.playing && s.shuffle).toBe(true);
    expect(s.repeat).toBe("context");
    expect([s.positionMs, s.durationMs, s.updatedAtMs]).toEqual([61_000, 252_000, 1234]);
    expect(s.volume).toBe(26214);
  });
});

describe("contextUri", () => {
  it("knows albums, playlists, artists and Liked Songs, and nothing else", () => {
    expect(m.contextUri("spotify:album:1o9mAOmNm3wT2NdyGV1Ard")).toBe("spotify:album:1o9mAOmNm3wT2NdyGV1Ard");
    expect(m.contextUri("spotify:user:someone:playlist:37i9dQ")).toBe("spotify:playlist:37i9dQ");
    for (const u of [m.likedOf("a.b_c"), "spotify:collection", "spotify:collection:tracks"]) expect(m.contextUri(u)).toBe(m.LIKED);
    for (const u of [null, undefined, "", "-", "spotify:track:1", "spotify:station:playlist:1", 7]) expect(m.contextUri(u)).toBeNull();
  });
});
