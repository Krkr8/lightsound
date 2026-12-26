import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { MetadataClient, MetadataError, batchEntries, batchRequest, decodeTrack, gidToId, idToGid, playlistSource, playlistSongs } from "./client";
import { Message, fields, joinBytes, writeField, writeUint } from "./proto";

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
const ARTIST = fixture("artist.bin");
const PLAYLIST = fixture("playlist.bin");
const CREEP = fixture("track-creep.bin");
const BABYDOLL = fixture("track-playlist.bin");
const CREEP_ID = "70LcF31zb1H0PyJoS1Sx1r";

/** A fetch fake that serves fixtures by URL and records every request. */
function server(route: (path: string) => { status: number; body?: Uint8Array }) {
  const seen: { path: string; auth: string | null }[] = [];
  const f = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    seen.push({ path, auth: new Headers(init?.headers).get("authorization") });
    const r = route(path);
    return new Response((r.body?.slice() ?? null) as BodyInit | null, { status: r.status });
  });
  return { f: f as unknown as typeof fetch, seen };
}

const trackPaths = (seen: { path: string }[]) =>
  seen.map((s) => s.path).filter((p) => p.startsWith("/metadata/4/track/")).map((p) => p.split("/").pop());

describe("proto reader", () => {
  it("reads varints, strings, nested messages and zigzag", () => {
    // field 1 varint 300, field 2 "hi", field 3 { field 7 sint -2 (zigzag 3) }
    const buf = new Uint8Array([0x08, 0xac, 0x02, 0x12, 0x02, 0x68, 0x69, 0x1a, 0x02, 0x38, 0x03]);
    const m = new Message(buf);
    expect(m.uint(1)).toBe(300);
    expect(m.string(2)).toBe("hi");
    expect(m.message(3)?.sint(7)).toBe(-2);
    expect(m.uint(9)).toBeUndefined();
  });
  it("rejects truncated input", () => {
    expect(() => fields(new Uint8Array([0x12, 0x05, 0x01]))).toThrow();
    expect(() => fields(new Uint8Array([0x08, 0x80]))).toThrow();
  });
});

describe("id ⇄ gid", () => {
  it("id ⇄ gid roundtrip", () => {
    expect(idToGid(CREEP_ID)).toBe("e666c6ccc4c7437f83552aa9bf4f2cfd");
    expect(gidToId("e666c6ccc4c7437f83552aa9bf4f2cfd")).toBe(CREEP_ID);
    for (const id of ["4Z8W4fKeB5YxbusRsdQVPb", "0000000000000000000001", "1o9mAOmNm3wT2NdyGV1Ard"]) {
      expect(gidToId(idToGid(id))).toBe(id);
    }
  });
  it("rejects ids that are not base-62", () => {
    expect(() => idToGid("not/an-id")).toThrow();
  });
});

describe("decodeTrack", () => {
  it("maps a metadata track to the Web API Track model", () => {
    const t = decodeTrack(CREEP);
    expect(t).toMatchObject({
      id: CREEP_ID,
      uri: `spotify:track:${CREEP_ID}`,
      name: "Creep",
      duration_ms: 238_640,
      explicit: true,
      is_playable: true,
      is_local: false,
      artists: [{ id: "4Z8W4fKeB5YxbusRsdQVPb", name: "Radiohead", uri: "spotify:artist:4Z8W4fKeB5YxbusRsdQVPb" }],
    });
    expect(t.album?.name).toBe("Pablo Honey");
    expect(t.album?.uri).toMatch(/^spotify:album:[0-9A-Za-z]{22}$/);
    // Largest cover first, like the Web API.
    expect(t.album?.images.map((i) => i.width)).toEqual([640, 300, 64]);
    expect(t.album?.images[0].url).toBe("https://i.scdn.co/image/ab67616d0000b273ec548c00d3ac2f10be73366d");
  });
});

describe("MetadataClient", () => {
  it("decodes artist top tracks fixture", async () => {
    const { f, seen } = server((p) => {
      if (p.startsWith("/metadata/4/artist/")) return { status: 200, body: ARTIST };
      if (p.endsWith(idToGid(CREEP_ID))) return { status: 200, body: CREEP };
      if (p.endsWith(idToGid("2fuYa3Lx06QQJAm0MjztKr"))) return { status: 404 };
      return { status: 200, body: BABYDOLL };
    });
    const c = new MetadataClient({ token: async () => "tok", fetch: f });
    const tracks = await c.artistTopTracks("4Z8W4fKeB5YxbusRsdQVPb");
    expect(seen[0]).toEqual({ path: `/metadata/4/artist/${idToGid("4Z8W4fKeB5YxbusRsdQVPb")}`, auth: "Bearer tok" });
    // All ten top tracks are looked up in order; the failed one is skipped, order kept.
    expect(trackPaths(seen).map((g) => gidToId(g!))).toEqual([
      "70LcF31zb1H0PyJoS1Sx1r", "2fuYa3Lx06QQJAm0MjztKr", "10nyNJ6zNy2YVYLrcwLccB", "5Qv2Nby1xTr9pQyjkrc94J",
      "73CKjW3vsUXRpy3NnX4H7F", "63OQupATfueTdZMWTxW03A", "0z1o5L7HJx562xZSATcIpY", "0YJ9FWWHn9EfnN0lHwbzvV",
      "4wajJ1o7jWIg62YqpkHC7S", "2a1iMaoWQ5MnvLFBDv4qkf",
    ]);
    expect(tracks).toHaveLength(9);
    expect(tracks[0].name).toBe("Creep");
    expect(tracks[1].name).toBe("Babydoll");
  });

  it("decodes playlist fixture with paging", async () => {
    const uris = playlistSongs(PLAYLIST).map((s) => s.uri);
    expect(uris).toHaveLength(50);
    expect(uris[0]).toBe("spotify:track:1o9mAOmNm3wT2NdyGV1Ard");
    const { f, seen } = server((p) => (p.startsWith("/playlist/v2/") ? { status: 200, body: PLAYLIST } : { status: 200, body: BABYDOLL }));
    const c = new MetadataClient({ token: async () => "tok", fetch: f });
    const page = await c.playlistTracks("37i9dQZF1DXcBWIGoYBM5M", 10, 20);
    expect(seen[0].path).toBe("/playlist/v2/playlist/37i9dQZF1DXcBWIGoYBM5M");
    expect(trackPaths(seen)).toEqual(uris.slice(10, 30).map((u) => idToGid(u.split(":")[2])));
    expect(page).toMatchObject({ total: 50, offset: 10, limit: 20, next: "metadata:30" });
    expect(page.items).toHaveLength(20);
    expect(page.items.map((t) => t.position)).toEqual(page.items.map((_, i) => 10 + i));
    expect(page.items.map((t) => t.added_at)).toEqual(playlistSongs(PLAYLIST).slice(10, 30).map((s) => s.added));
    expect(playlistSongs(PLAYLIST)[0].added).toBe("2026-11-06T05:02:41.791Z");

    const last = await c.playlistTracks("37i9dQZF1DXcBWIGoYBM5M", 40, 100);
    expect(last).toMatchObject({ total: 50, offset: 40, next: null });
    expect(last.items).toHaveLength(10);
  });

  it("retries once with a refreshed token on 401", async () => {
    let n = 0;
    const { f } = server(() => (n++ === 0 ? { status: 401 } : { status: 200, body: CREEP }));
    const token = vi.fn(async (force?: boolean) => (force ? "new" : "old"));
    const c = new MetadataClient({ token, fetch: f });
    expect(await c.track(CREEP_ID)).toMatchObject({ name: "Creep" });
    expect(token.mock.calls).toEqual([[false], [true]]);
  });

  it("does not retry a second 401", async () => {
    const { f } = server(() => ({ status: 401 }));
    const token = vi.fn(async (force?: boolean) => (force ? "new" : "old"));
    const c = new MetadataClient({ token, fetch: f });
    await expect(c.track(CREEP_ID)).rejects.toMatchObject({ status: 401 });
    expect(vi.mocked(f)).toHaveBeenCalledTimes(2);
  });

  it("a refused token shares one refresh and stops the batch", async () => {
    const { f, seen } = server((p) => (p.startsWith("/playlist/v2/") ? { status: 200, body: PLAYLIST } : { status: 401 }));
    const token = vi.fn(async (force?: boolean) => (force ? "new" : "old"));
    const c = new MetadataClient({ token, fetch: f });
    await expect(c.playlistTracks("37i9dQZF1DXcBWIGoYBM5M", 0, 50)).rejects.toMatchObject({ status: 401 });
    // The first wave of 8 lookups shares one forced refresh; nothing past the first wave starts.
    expect(token.mock.calls.filter(([force]) => force)).toHaveLength(1);
    expect(trackPaths(seen).length).toBeLessThanOrEqual(16);
  });

  it("never runs more than 8 lookups at once", async () => {
    let live = 0;
    let peak = 0;
    const f = (async (url: string | URL | Request) => {
      const path = new URL(String(url)).pathname;
      if (path.startsWith("/playlist/v2/")) return new Response(PLAYLIST.slice(), { status: 200 });
      live++;
      peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, 1));
      live--;
      return new Response(BABYDOLL.slice(), { status: 200 });
    }) as typeof fetch;
    const c = new MetadataClient({ token: async () => "tok", fetch: f });
    expect((await c.playlistTracks("37i9dQZF1DXcBWIGoYBM5M", 0, 50)).items).toHaveLength(50);
    expect(peak).toBe(8);
  });

  it("reports other failures with their status", async () => {
    const { f } = server(() => ({ status: 403 }));
    const c = new MetadataClient({ token: async () => "tok", fetch: f });
    await expect(c.artistTopTracks("4Z8W4fKeB5YxbusRsdQVPb")).rejects.toMatchObject({ status: 403 });
    await expect(c.artistTopTracks("4Z8W4fKeB5YxbusRsdQVPb")).rejects.toBeInstanceOf(MetadataError);
  });
});

const PL = "37i9dQZF1DXcBWIGoYBM5M";
const RADIOHEAD = "4Z8W4fKeB5YxbusRsdQVPb";
/** A batch response: `[uri, data]`, where null data means Spotify has nothing for that URI. */
const batchBody = (kind: number, entries: [string, Uint8Array | null][]) =>
  writeField(2, joinBytes([writeUint(2, kind), ...entries.map(([uri, data]) =>
    writeField(3, joinBytes([writeField(2, uri), ...(data ? [writeField(3, joinBytes([writeField(1, "type"), writeField(2, data)]))] : [])])))]));
const askedFor = (body: Uint8Array) => new Message(body).messages(2).map((e) => ({ uri: e.string(1)!, kind: e.message(2)!.uint(1)! }));

describe("batched requests", () => {
  /** Serves the playlist and answers batches in reverse order, as Spotify may. */
  function batching(data: (uri: string) => Uint8Array | null) {
    const paths: string[] = [];
    const batches: { uri: string; kind: number }[][] = [];
    const f = (async (url: string, init?: RequestInit) => {
      const path = new URL(url).pathname;
      paths.push(path);
      if (path.startsWith("/playlist/v2/")) return new Response(PLAYLIST.slice());
      if (path.startsWith("/metadata/4/artist/")) return new Response(ARTIST.slice());
      const asked = askedFor(init!.body as Uint8Array);
      batches.push(asked);
      return new Response(batchBody(asked[0].kind, asked.map((e): [string, Uint8Array | null] => [e.uri, data(e.uri)]).reverse()) as BodyInit);
    }) as unknown as typeof fetch;
    return { c: new MetadataClient({ token: async () => "tok", fetch: f }), paths, batches };
  }

  it("round-trips requests and responses", () => {
    expect(askedFor(batchRequest(["a", "b"], 185))).toEqual([{ uri: "a", kind: 185 }, { uri: "b", kind: 185 }]);
    expect([...batchEntries(batchBody(10, [["a", CREEP], ["b", null]]))].map(([u, d]) => [u, d.length])).toEqual([["a", CREEP.length]]);
  });

  it("lists a playlist page with two requests, later pages with one, in playlist order", async () => {
    const uris = playlistSongs(PLAYLIST).map((s) => s.uri);
    const { c, paths, batches } = batching((u) => (u === uris[0] ? CREEP : u === uris[1] ? null : BABYDOLL));
    expect(c.hasPlaylist(PL)).toBe(false);
    const first = await c.playlistTracks(PL, 0, 30);
    expect(paths).toEqual([`/playlist/v2/playlist/${PL}`, "/extended-metadata/v0/extended-metadata"]);
    expect(batches[0].map((b) => b.uri)).toEqual(uris.slice(0, 30));
    expect(first.items).toHaveLength(29); // the song Spotify has nothing for is skipped
    expect(first.items.slice(0, 2).map((t) => t.name)).toEqual(["Creep", "Babydoll"]);
    expect(c.hasPlaylist(PL)).toBe(true);
    expect((await c.playlistTracks(PL, 30, 30)).items).toHaveLength(20);
    expect(paths).toHaveLength(3);
    // Opening it again downloads the playlist again: it may have changed.
    await c.playlistTracks(PL, 0, 30);
    expect(paths.filter((p) => p.startsWith("/playlist/"))).toHaveLength(2);
  });

  it("looks songs up one by one when the batch request fails", async () => {
    const { f, seen } = server((p) =>
      p.startsWith("/extended-metadata/") ? { status: 500 } : { status: 200, body: p.startsWith("/playlist/") ? PLAYLIST : BABYDOLL });
    const c = new MetadataClient({ token: async () => "tok", fetch: f });
    expect((await c.playlistTracks(PL, 0, 20)).items).toHaveLength(20);
    expect(trackPaths(seen)).toHaveLength(20);
  });

  it("reopening an artist reuses the top songs", async () => {
    const { c, paths } = batching(() => CREEP);
    expect(await c.artistTopTracks(RADIOHEAD)).toHaveLength(10);
    await c.artistTopTracks(RADIOHEAD);
    expect(paths).toHaveLength(2);
    c.forget();
    await c.artistTopTracks(RADIOHEAD);
    expect(paths).toHaveLength(4);
  });

  it("reads total plays in the order asked, 100 per request", async () => {
    const uri = (i: number) => `spotify:track:${gidToId(i.toString(16).padStart(32, "0"))}`;
    const n = new Map(Array.from({ length: 150 }, (_, i) => [uri(i), i]));
    const { c, batches } = batching((u) => (n.get(u) === 3 ? null : writeUint(3, 3_320_951_284 + n.get(u)!)));
    const got = await c.trackPlays([...n.keys(), "spotify:local:x"]);
    expect(batches.map((b) => b.length)).toEqual([100, 50]);
    expect(batches[0][0].kind).toBe(185);
    expect(got).toHaveLength(151);
    expect([got[0], got[3], got[149], got[150]]).toEqual([3_320_951_284, null, 3_320_951_433, null]);
  });
});

describe("monthly listeners", () => {
  function client(about: () => Response) {
    const seen: string[] = [];
    const f = (async (url: string) => {
      seen.push(url);
      return about();
    }) as unknown as typeof fetch;
    return { c: new MetadataClient({ token: async () => "tok", fetch: f }), seen };
  }

  it("come from the artist's about data, once per artist", async () => {
    const { c, seen } = client(() => Response.json({ monthlyListeners: 12 }));
    expect(await Promise.all([c.monthlyListeners(RADIOHEAD), c.monthlyListeners(RADIOHEAD)])).toEqual([12, 12]);
    expect(seen).toEqual([`https://spclient.wg.spotify.com/creatorabout/v0/artist-insights/${RADIOHEAD}`]);
  });
  it("are null when Spotify shows none", async () => {
    expect(await client(() => Response.json({})).c.monthlyListeners(RADIOHEAD)).toBeNull();
  });
  it("a failed request asks nowhere else and is not remembered", async () => {
    const { c, seen } = client(() => new Response(null, { status: 404 }));
    await expect(c.monthlyListeners(RADIOHEAD)).rejects.toThrow(MetadataError);
    await expect(c.monthlyListeners(RADIOHEAD)).rejects.toThrow(MetadataError);
    expect(seen).toHaveLength(2);
    expect(seen.every((u) => u.startsWith("https://spclient.wg.spotify.com/"))).toBe(true);
  });
  it("rejects an id that isn't one", async () => {
    await expect(client(() => new Response()).c.monthlyListeners("../x")).rejects.toThrow("Invalid Spotify id");
  });
});

// Ported from 0.x commands.rs playlist_source_tests.
describe("playlistSource", () => {
  it("web page with tracks is used", () => expect(playlistSource(0, false, false)).toBe("web"));
  it("empty first page uses metadata when connected", () => expect(playlistSource(0, true, true)).toBe("metadata"));
  it("empty first page without playback asks to connect", () => expect(playlistSource(0, true, false)).toBe("need-playback"));
  it("empty later page without playback is just the end", () => expect(playlistSource(100, true, false)).toBe("web"));
  it("empty later page continues from metadata when connected", () => expect(playlistSource(100, true, true)).toBe("metadata"));
});
