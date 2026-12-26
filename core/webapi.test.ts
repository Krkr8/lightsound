import { describe, expect, it, vi } from "vitest";
import { Budget } from "./budget";
import { errors } from "./oauth";
import * as m from "./models";
import { limitMessage } from "./limitText";
import { ApiError, OFFLINE, RateLimited, REQUEST_MS, WebApi, chunksOf40, encodeQuery, fillAlbum, limitGroup, playBody, retryAfterSecs, volumePercent, withDevice } from "./webapi";

type Call = { url: string; method: string; headers: Record<string, string>; body: string | undefined };
const ok = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status });

function setup(responses: Array<() => Response>, auth?: { accessToken: (k: string, force?: boolean) => Promise<string> }) {
  const calls: Call[] = [];
  let i = 0;
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, method: init.method!, headers: init.headers as Record<string, string>, body: init.body as string | undefined });
    return responses[i++]!();
  }) as unknown as typeof fetch;
  const sleeps: number[] = [];
  const emit = vi.fn();
  let clock = 1_000_000;
  const budget = new Budget(emit, () => clock);
  const a = auth ?? { accessToken: async () => "tok" };
  const api = new WebApi(a, { base: "http://x", fetch: f, budget, sleep: async (ms) => void sleeps.push(ms), now: () => clock });
  return { api, calls, sleeps, emit, budget, tick: (ms: number) => (clock += ms) };
}
const tooMany = (retry: string) => () => new Response(null, { status: 429, headers: { "Retry-After": retry } });

describe("helpers", () => {
  it("parses Retry-After", () => {
    expect(retryAfterSecs(null)).toBe(5);
    expect(retryAfterSecs("3")).toBe(3);
    expect(retryAfterSecs("45")).toBe(45);
    expect(retryAfterSecs("x")).toBe(5);
  });
  it("fillAlbum sets a missing album only", () => {
    const parent: m.AlbumRef = { id: "al", name: "Parent", uri: null, images: [] };
    const a = m.track({ name: "a" });
    const b = m.track({ name: "b", album: { name: "Own" } });
    fillAlbum([a, b], parent);
    expect(a.album!.name).toBe("Parent");
    expect(b.album!.name).toBe("Own");
  });
  it("contains chunks keep order", () => {
    const uris = Array.from({ length: 85 }, (_, i) => `spotify:track:${i}`);
    const c = chunksOf40(uris);
    expect(c.map((x) => x.length)).toEqual([40, 40, 5]);
    expect(c[2][4]).toBe("spotify:track:84");
  });
  it("encodes the search query", () => {
    expect(encodeQuery("a b&c")).toBe("a%20b%26c");
    expect(encodeQuery("it's (x)")).toBe("it%27s%20%28x%29");
  });
  it("play body for a context with a start track", () => {
    expect(playBody("spotify:album:a", [], "spotify:track:t")).toEqual({ context_uri: "spotify:album:a", offset: { uri: "spotify:track:t" } });
  });
  it("play body for a track list", () => {
    expect(playBody(null, ["spotify:track:1", "spotify:track:2"], null)).toEqual({ uris: ["spotify:track:1", "spotify:track:2"] });
  });
  it("converts volume to percent", () => {
    expect(volumePercent(0)).toBe(0);
    expect(volumePercent(65535)).toBe(100);
    expect(volumePercent(32768)).toBe(50);
  });
  it("adds device_id to player paths", () => {
    expect(withDevice("/me/player/pause", null)).toBe("/me/player/pause");
    expect(withDevice("/me/player/pause", "d 1")).toBe("/me/player/pause?device_id=d%201");
    expect(withDevice("/me/player/seek?position_ms=5", "d")).toBe("/me/player/seek?position_ms=5&device_id=d");
  });
});

describe("requests", () => {
  it("retries a rate-limited request once", async () => {
    const { api, sleeps } = setup([tooMany("0"), ok({ id: "me1" })]);
    expect((await api.me()).id).toBe("me1");
    expect(sleeps).toEqual([0]);
  });
  it("a second rate limit returns an error", async () => {
    const { api } = setup([tooMany("0"), tooMany("0")]);
    await expect(api.me()).rejects.toMatchObject({ kind: "rate-limited", retryAfter: 0, message: expect.stringMatching(/^Spotify is limiting requests until \d\d:\d\d$/) });
  });
  it("refreshes once on 401", async () => {
    const accessToken = vi.fn(async (_k: string, force?: boolean) => (force ? "new" : "old"));
    const { api, calls } = setup([() => new Response(null, { status: 401 }), ok({ id: "me" })], { accessToken });
    await api.me();
    expect(calls.map((c) => c.headers.Authorization)).toEqual(["Bearer old", "Bearer new"]);
  });
  it("a second 401 is Unauthorized", async () => {
    const { api } = setup([() => new Response(null, { status: 401 }), () => new Response(null, { status: 401 })]);
    await expect(api.me()).rejects.toMatchObject({ kind: "unauthorized", message: "Not signed in to your Spotify library." });
  });
  it("maps other statuses and network failures", async () => {
    const { api } = setup([() => new Response("nope", { status: 404 })]);
    await expect(api.me()).rejects.toMatchObject({ kind: "http", status: 404, message: "Spotify answered with an error (404)." });
    const f = (async () => { throw new Error("down"); }) as unknown as typeof fetch;
    const n = new WebApi({ accessToken: async () => "t" }, { fetch: f });
    await expect(n.me()).rejects.toMatchObject({ kind: "network", message: OFFLINE });
  });
  it("says what went wrong in plain words", () => {
    const says = (status: number, error: unknown) => ApiError.http(status, JSON.stringify({ error })).message;
    expect(says(404, { status: 404, message: "Player command failed: No active device found", reason: "NO_ACTIVE_DEVICE" }))
      .toBe("No Spotify device is active. Start a song here or open Spotify on another device.");
    expect(says(403, { status: 403, message: "Player command failed: Restriction violated", reason: "UNKNOWN" }))
      .toBe("Spotify doesn't allow that right now.");
    expect(says(403, { status: 403, message: "Player command failed: Premium required", reason: "PREMIUM_REQUIRED" }))
      .toBe("Spotify Premium is required for that.");
    expect(says(503, { status: 503, message: "Service unavailable" })).toBe("Spotify has a problem right now (503). Try again in a moment.");
    expect(says(400, { status: 400, message: "Invalid base62 id" })).toBe("Spotify said: Invalid base62 id (400)");
    expect(ApiError.http(502, "<html>Bad gateway</html>").message).toBe("Spotify has a problem right now (502). Try again in a moment.");
    expect(ApiError.http(404, "").message).toBe("Spotify answered with an error (404).");
  });
  it("every request has a time limit, and a read that runs into it is tried on a new connection", async () => {
    const limits = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const c = new AbortController();
      setTimeout(() => c.abort(new DOMException("timed out", "TimeoutError")), ms / 1000);
      return c.signal;
    });
    let asked = 0;
    const f = ((_url: string, init: RequestInit) =>
      ++asked === 1
        ? new Promise((_ok, fail) => init.signal!.addEventListener("abort", () => fail(init.signal!.reason)))
        : Promise.resolve(Response.json({ id: "me" }))) as unknown as typeof fetch;
    const api = new WebApi({ accessToken: async () => "t" }, { fetch: f, sleep: async () => {} });
    expect((await api.me()).id).toBe("me");
    expect(asked).toBe(2);
    expect(limits).toHaveBeenCalledWith(REQUEST_MS);
    expect(REQUEST_MS).toBe(15_000);
    asked = 0;
    await expect(api.nextOn(null)).rejects.toMatchObject({ kind: "network", message: OFFLINE });
    expect(asked).toBe(1);
    limits.mockRestore();
  });
  it("a read whose connection fails is tried once more; a command is not", async () => {
    const pauses: number[] = [];
    const flaky = (fails: number) => {
      let calls = 0;
      const f = (async () => {
        if (calls++ < fails) throw new TypeError("fetch failed");
        return Response.json({ id: "me", display_name: "Me", images: [] });
      }) as unknown as typeof fetch;
      return { api: new WebApi({ accessToken: async () => "t" }, { fetch: f, sleep: async (ms) => void pauses.push(ms) }), calls: () => calls };
    };
    const once = flaky(1);
    expect(await once.api.me()).toMatchObject({ id: "me" });
    expect(once.calls()).toBe(2);
    expect(pauses).toHaveLength(1);
    const offline = flaky(9);
    await expect(offline.api.me()).rejects.toMatchObject({ kind: "network" });
    expect(offline.calls()).toBe(2);
    const command = flaky(1);
    await expect(command.api.nextOn(null)).rejects.toMatchObject({ kind: "network" });
    expect(command.calls()).toBe(1);
  });
  it("a failed token refresh is Unauthorized when revoked, network otherwise", async () => {
    const revoked = setup([], { accessToken: async () => { throw errors.revoked(); } });
    await expect(revoked.api.me()).rejects.toMatchObject({ kind: "unauthorized" });
    const down = setup([], { accessToken: async () => { throw errors.http("offline"); } });
    await expect(down.api.me()).rejects.toBeInstanceOf(ApiError);
    await expect(down.api.me()).rejects.toMatchObject({ kind: "network" });
  });
  it("asks for at most 10 of an artist's releases, the most Spotify allows", async () => {
    const { api, calls } = setup([ok({ items: [], total: 0, offset: 0, limit: 10, next: null })]);
    await api.artistAlbums("a", "album");
    expect(calls[0].url).toBe("http://x/artists/a/albums?include_groups=album&limit=10&offset=0");
  });
  it("library_contains concatenates chunks", async () => {
    const { api, calls } = setup([ok(Array(40).fill(true)), ok([false, false, false, false, true])]);
    const uris = Array.from({ length: 45 }, (_, i) => `spotify:track:${i}`);
    const got = await api.libraryContains(uris);
    expect(got).toHaveLength(45);
    expect(got.slice(0, 40).every(Boolean)).toBe(true);
    expect(got.slice(40)).toEqual([false, false, false, false, true]);
    expect(calls[0].url.startsWith("http://x/me/library/contains?uris=")).toBe(true);
  });
  it("saves and removes through /me/library in chunks, with the URIs in the address", async () => {
    const { api, calls } = setup([ok(null), ok(null), ok(null)]);
    const uris = Array.from({ length: 41 }, (_, i) => `spotify:track:${i}`);
    await api.saveToLibrary(uris);
    await api.removeFromLibrary(["spotify:track:a", "spotify:playlist:b"]);
    expect(calls.map((c) => c.method)).toEqual(["PUT", "PUT", "DELETE"]);
    expect(calls[2].url).toBe("http://x/me/library?uris=spotify%3Atrack%3Aa%2Cspotify%3Aplaylist%3Ab");
    expect(new URL(calls[0].url).searchParams.get("uris")!.split(",")).toEqual(uris.slice(0, 40));
    // Spotify answers "Missing required field: uris" when they are in the body.
    expect(calls.every((c) => c.body === undefined)).toBe(true);
  });
  it("changes a playlist's details; a space clears the description", async () => {
    const { api, calls } = setup([ok(null), ok(null)]);
    await api.editPlaylist("pl1", "Late", "Slow songs");
    await api.editPlaylist("pl1", "Late", "");
    expect(calls.map((c) => [c.method, c.url, JSON.parse(c.body!)])).toEqual([
      ["PUT", "http://x/playlists/pl1", { name: "Late", description: "Slow songs" }],
      ["PUT", "http://x/playlists/pl1", { name: "Late", description: " " }],
    ]);
  });
  it("removes songs 100 at a time, each time from the version the last answer named", async () => {
    const { api, calls } = setup([ok({ snapshot_id: "s2" }), ok({ snapshot_id: "s3" })]);
    const uris = Array.from({ length: 101 }, (_, i) => `spotify:track:${i}`);
    expect(await api.removeFromPlaylist("pl1", uris, "s1")).toBe("s3");
    expect(calls.map((c) => [c.method, c.url])).toEqual(Array(2).fill(["DELETE", "http://x/playlists/pl1/items"]));
    const [a, b] = calls.map((c) => JSON.parse(c.body!) as { items: unknown[]; snapshot_id: string });
    expect([a!.items.length, a!.items[0], a!.snapshot_id]).toEqual([100, { uri: "spotify:track:0" }, "s1"]);
    expect(b).toEqual({ items: [{ uri: "spotify:track:100" }], snapshot_id: "s2" });
  });
  it("moves a song up or down to where it was asked for", async () => {
    const { api, calls } = setup([ok({ snapshot_id: "s2" }), ok("")]);
    expect(await api.moveInPlaylist("pl1", 2, 5, "s1")).toBe("s2");
    expect(await api.moveInPlaylist("pl1", 5, 0, null)).toBeNull();
    expect(calls.map((c) => JSON.parse(c.body!))).toEqual([
      { range_start: 2, insert_before: 6, range_length: 1, snapshot_id: "s1" },
      { range_start: 5, insert_before: 0, range_length: 1 },
    ]);
  });
  it("asks only for the playlist fields it reads, and still for the paging ones", async () => {
    const { api, calls } = setup([
      ok({ id: "pl1", name: "Mix", uri: "spotify:playlist:pl1", description: null, images: [], owner: { id: "me", display_name: "Me", uri: null }, items: { total: 75 } }),
      ok({ limit: 100, offset: 100, total: 101, next: null, items: [{ added_at: "2026-01-01", item: { type: "track", id: "t", name: "T", uri: "spotify:track:t", duration_ms: 1, artists: [], album: null } }] }),
    ]);
    expect((await api.playlist("pl1")).items!.total).toBe(75);
    const page = await api.playlistItems("pl1", 100);
    expect([page.total, page.offset, page.next, page.items.length]).toEqual([101, 100, null, 1]);
    const [head, items] = calls.map((c) => new URL(c.url));
    expect(head!.pathname).toBe("/playlists/pl1");
    expect(head!.searchParams.get("fields")).toMatch(/^id,name,uri,.*snapshot_id,items\(total\)$/);
    expect([items!.pathname, items!.searchParams.get("limit"), items!.searchParams.get("offset")]).toEqual(["/playlists/pl1/items", "100", "100"]);
    expect(items!.searchParams.get("additional_types")).toBe("track,episode");
    expect(items!.searchParams.get("fields")).toMatch(/^limit,offset,total,next,items\(added_at,item\(type,/);
  });
  it("asks for as little as it needs to see whether a list changed", async () => {
    const { api, calls } = setup([ok({ total: 812, items: [] }), ok({ total: 3, items: [] }), ok({ items: [] }), ok({ items: [] })]);
    expect((await api.savedTracks(0, 1)).total).toBe(812);
    await api.savedAlbums(0, 1);
    await api.recentlyPlayed(1700000000123);
    await api.recentlyPlayed();
    expect(calls.map((c) => c.url.slice(8))).toEqual([
      "/me/tracks?limit=1&offset=0", "/me/albums?limit=1&offset=0",
      "/me/player/recently-played?limit=50&after=1700000000123", "/me/player/recently-played?limit=50",
    ]);
  });
  it("create playlist posts the name, private", async () => {
    const body = { id: "pl9", name: "My Playlist #3", uri: "spotify:playlist:pl9", images: [], owner: { id: "me", display_name: "Me", uri: null }, description: null, items: null };
    const { api, calls } = setup([ok(body, 201)]);
    const pl = await api.createPlaylist("My Playlist #3");
    expect(pl.id).toBe("pl9");
    expect(calls[0].method + " " + calls[0].url).toBe("POST http://x/me/playlists");
    expect(JSON.parse(calls[0].body!)).toEqual({ name: "My Playlist #3", public: false });
  });
  it("add to playlist posts uris, 100 per request", async () => {
    const { api, calls } = setup([ok({ snapshot_id: "s" }), ok({}), ok({})]);
    await api.addToPlaylist("pl1", ["spotify:track:a", "spotify:track:b"]);
    expect(calls[0].method + " " + calls[0].url).toBe("POST http://x/playlists/pl1/items");
    expect(JSON.parse(calls[0].body!)).toEqual({ uris: ["spotify:track:a", "spotify:track:b"] });
    await api.addToPlaylist("pl1", Array.from({ length: 150 }, (_, i) => `u${i}`));
    expect(calls).toHaveLength(3);
  });
  it("current playback is null on 204", async () => {
    const { api } = setup([() => new Response(null, { status: 204 })]);
    expect(await api.currentPlayback()).toBeNull();
  });
  it("player controls hit the right paths", async () => {
    const { api, calls } = setup(Array(6).fill(ok({})));
    await api.pauseOn("d1");
    await api.nextOn(null);
    await api.seekOn("d1", 5000);
    await api.volumeOn(null, 40);
    await api.shuffleOn(null, true);
    await api.repeatOn("d1", "track");
    expect(calls.map((c) => `${c.method} ${c.url.slice(8)}`)).toEqual([
      "PUT /me/player/pause?device_id=d1",
      "POST /me/player/next",
      "PUT /me/player/seek?position_ms=5000&device_id=d1",
      "PUT /me/player/volume?volume_percent=40",
      "PUT /me/player/shuffle?state=true",
      "PUT /me/player/repeat?state=track&device_id=d1",
    ]);
  });
  it("album fills in the album on tracks", async () => {
    const { api } = setup([ok({ id: "al", name: "A", uri: "spotify:album:al", tracks: { items: [{ name: "t" }] } })]);
    expect((await api.album("al")).tracks!.items[0].album!.name).toBe("A");
  });
});

describe("call budget", () => {
  it("counts automatic and user calls per hour", async () => {
    const { api, budget, tick } = setup([ok({}), ok({}), ok({})]);
    await api.me({ automatic: true });
    await api.me({ automatic: true });
    tick(1000);
    await api.me();
    expect(budget.perHour()).toEqual({ automatic: 2, user: 1 });
  });
  it("stops automatic calls until Retry-After", async () => {
    const { api, calls, emit, budget, tick } = setup([tooMany("600"), ok({ id: "later" })]);
    await expect(api.me({ automatic: true })).rejects.toBeInstanceOf(RateLimited);
    expect(emit).toHaveBeenCalledTimes(1);
    const until = budget.blockedUntil!;
    expect(emit).toHaveBeenCalledWith("rate-limited", { until });
    expect(until - 1_000_000).toBe(600_000);
    await expect(api.me({ automatic: true })).rejects.toBeInstanceOf(RateLimited);
    expect(calls).toHaveLength(1); // the second automatic call never went out
    expect(emit).toHaveBeenCalledTimes(1);
    tick(600_000);
    expect((await api.me({ automatic: true })).id).toBe("later");
  });
  it("asks nothing more of a limited address, and still uses the others", async () => {
    const { api, calls, sleeps } = setup([tooMany("600"), ok({ tracks: null }), ok({})]);
    await expect(api.savedTracks()).rejects.toMatchObject({ kind: "rate-limited", message: limitMessage(1_000_000 + 600_000) });
    await expect(api.savedTracks(50)).rejects.toMatchObject({ kind: "rate-limited", retryAfter: 600 });
    await api.search("x", ["track"]);
    await expect(api.me({ automatic: true })).rejects.toBeInstanceOf(RateLimited);
    await api.me();
    expect(calls.map((c) => c.url.split("?")[0])).toEqual(["http://x/me/tracks", "http://x/search", "http://x/me"]);
    expect(sleeps).toEqual([]); // no waiting on a long limit
  });
  it("a limit on asking what plays leaves the buttons working", async () => {
    const { api, calls } = setup([tooMany("600"), ok({})]);
    await expect(api.currentPlayback({ automatic: true })).rejects.toBeInstanceOf(RateLimited);
    await api.pauseOn(null);
    expect(calls).toHaveLength(2);
  });
  it("waits as long as Spotify says, up to a minute, and says so from 10 s", async () => {
    const { api, emit, sleeps } = setup([tooMany("45"), ok({ id: "me1" }), tooMany("9"), ok({ id: "me1" })]);
    expect((await api.me()).id).toBe("me1");
    expect(sleeps).toEqual([45_000]);
    expect(emit).toHaveBeenCalledWith("rate-limited", { until: 1_045_000 });
    await api.me();
    expect(emit).toHaveBeenCalledTimes(1);
  });
  it("a player command isn't carried out half a minute later", async () => {
    const { api, sleeps, budget } = setup([tooMany("30")]);
    await expect(api.pauseOn(null)).rejects.toMatchObject({ kind: "rate-limited", retryAfter: 30 });
    expect(sleeps).toEqual([]);
    expect(budget.blockedUntil).toBeNull();
  });
  it("a used-up quota isn't asked again, however short the wait", async () => {
    const quota = () => new Response(JSON.stringify({ error: { status: 429, message: "x", reason: "QUOTA_EXCEEDED" } }), { status: 429, headers: { "Retry-After": "3" } });
    const { api, calls, sleeps, budget } = setup([quota]);
    await expect(api.me()).rejects.toMatchObject({ kind: "rate-limited", retryAfter: 60 });
    await expect(api.me()).rejects.toBeInstanceOf(RateLimited);
    expect(calls).toHaveLength(1);
    expect(sleeps).toEqual([]);
    api.newApp();
    expect(budget.blockedUntil).toBeNull();
  });
  it("groups addresses", () => {
    const groups = [["GET", "/me"], ["GET", "/me/tracks?limit=50"], ["GET", "/me/player/queue"], ["PUT", "/me/player/play?device_id=d"], ["GET", "/albums/x/tracks"], ["GET", "/search?q=a/b"]];
    expect(groups.map(([method, path]) => limitGroup(method, path))).toEqual(["me", "me/tracks", "me/player", "change me/player", "albums", "search"]);
  });
});

describe("remembered catalogue pages", () => {
  const album = { id: "al", name: "A", uri: "spotify:album:al", images: [], artists: [], tracks: { items: [], total: 120, limit: 50, offset: 0, next: "n" } };
  const page = { items: [{ name: "t" }], total: 120, limit: 50, offset: 50, next: null };
  it("an album's later pages don't fetch the album again", async () => {
    const { api, calls } = setup([ok(album), ok(page), ok(page)]);
    await api.album("al");
    expect((await api.albumTracks("al", 50)).items[0].album?.name).toBe("A");
    await api.albumTracks("al", 100);
    expect(calls.map((c) => c.url)).toEqual(["http://x/albums/al", "http://x/albums/al/tracks?limit=50&offset=50", "http://x/albums/al/tracks?limit=50&offset=100"]);
  });
  it("reopening an artist makes no requests until log-out forgets it", async () => {
    const artist = ok({ id: "ar", name: "R" });
    const releases = ok({ items: [], total: 0, limit: 20, offset: 0, next: null });
    const { api, calls } = setup([artist, releases, artist]);
    for (let i = 0; i < 2; i++) {
      await api.artist("ar");
      await api.artistAlbums("ar", "album");
    }
    expect(calls).toHaveLength(2);
    api.forget();
    await api.artist("ar");
    expect(calls).toHaveLength(3);
  });
});
