import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { dispatch } from "./bridge";
import { registry, type Ctx } from "./commands";
import { Budget } from "./budget";
import { ApiError, OFFLINE, WebApi } from "./webapi";
import { ConnectError } from "./connect";
import { LIKED, type PlayerState } from "./models";
import { ErrorLog } from "./report";
import { DEFAULT_SETTINGS, type Settings } from "./settings";
import type { Token } from "./types";

const metaTrack = { id: "m", name: "From metadata", uri: "spotify:track:m" };
const goodToken: Token = { access: "a", refresh: "r", expiresAt: 9e9, scopes: ["streaming", "user-read-email", "user-read-private"] };

function fake(
  over: {
    engine?: string | null;
    remote?: boolean;
    playing?: boolean;
    tokens?: Partial<Record<string, Token>>;
    api?: Record<string, (...a: unknown[]) => unknown>;
    /** The queue as Connect tells it. */
    connect?: () => { uri: string }[];
  } = {},
) {
  const events: [string, unknown][] = [];
  let settings: Settings = { ...DEFAULT_SETTINGS, client_id: "0123456789abcdef0123456789abcdef" };
  const calls: [string, ...unknown[]][] = [];
  const api = new Proxy(
    {},
    {
      get: (_t, name: string) => async (...a: unknown[]) => {
        calls.push([name, ...a]);
        if (over.api?.[name]) return over.api[name](...a);
        return name === "libraryContains" ? [true] : undefined;
      },
    },
  );
  const stored = { ...over.tokens };
  const ctx = {
    emit: (e: string, p: unknown) => void events.push([e, p]),
    settings: { get: () => ({ ...settings }), update: (p: Partial<Settings>) => (settings = { ...settings, ...p }) },
    api,
    auth: { accessToken: vi.fn(async () => "tok") },
    tokens: {
      load: (k: string) => stored[k] ?? null,
      save: (k: string, t: Token) => void (stored[k] = t),
      clear: (k?: string) => (k ? delete stored[k] : Object.keys(stored).forEach((x) => delete stored[x])),
    },
    runtime: {
      engineDeviceId: over.engine === undefined ? "dev1" : over.engine,
      remoteActive: over.remote ?? false,
      lastState: over.playing === undefined ? null : { playing: over.playing, volume: 0 },
    },
    lyrics: { get: vi.fn(async () => ({ synced: null, plain: "la", instrumental: false })) },
    meta: {
      artistTopTracks: vi.fn(async () => [metaTrack]),
      playlistTracks: vi.fn(async (_id: string, offset: number, limit: number) => ({ items: [metaTrack], total: 1, offset, limit, next: null })),
      hasPlaylist: vi.fn(() => false),
      songs: vi.fn(async (uris: string[]) => uris.map((uri) => ({ uri }))),
      trackPlays: vi.fn(async (uris: string[]) => uris.map(() => 7)),
      monthlyListeners: vi.fn(async () => 46),
      forget: vi.fn(),
    },
    connect: { reorder: vi.fn(async (change: (n: { uri: string }[]) => { uri: string }[]) => change(over.connect?.() ?? []).map((t) => t.uri)), close: vi.fn() },
    poke: vi.fn(),
    sending: vi.fn((_newSong?: boolean): (() => void) => () => ctx.poke()),
    burst: vi.fn(),
    setLocalPlaying: vi.fn(),
    signIn: vi.fn(async () => goodToken),
    login: { begin: () => new AbortController().signal, cancel: vi.fn() },
    updater: { check: vi.fn(async () => ({ available: false })), install: vi.fn(async () => {}) },
    restart: vi.fn(),
  } as unknown as Ctx;
  return { ctx, events, calls, stored };
}
const run = (c: Ctx, name: string, args: Record<string, unknown> = {}) => dispatch(registry, c, name, args);

describe("report_state and the single player-bar writer", () => {
  const st = (o: object = {}) => ({ playing: true, volume: 7, positionMs: 0, title: "T", ...o });
  it("local SDK state is not emitted while a remote device is active", async () => {
    const { ctx, events } = fake({ remote: true });
    await run(ctx, "report_state", { state: st() });
    expect(events).toEqual([]);
    expect(ctx.runtime.localState).toMatchObject({ title: "T" });
    expect(ctx.setLocalPlaying).toHaveBeenCalledWith(true);
  });
  it("local SDK state is emitted and remembered when no remote is active", async () => {
    const { ctx, events } = fake();
    await run(ctx, "report_state", { state: st() });
    expect(events).toEqual([["player-state", expect.objectContaining({ title: "T" })]]);
    expect(ctx.runtime.lastState).toMatchObject({ title: "T" });
  });
  it("local playback while remote active triggers one poke", async () => {
    const { ctx } = fake({ remote: true });
    await run(ctx, "report_state", { state: st() });
    expect(ctx.poke).toHaveBeenCalledTimes(1);
    const b = fake({ remote: true });
    await run(b.ctx, "report_state", { state: st({ playing: false }) });
    const c = fake();
    await run(c.ctx, "report_state", { state: st() });
    expect(b.ctx.poke).not.toHaveBeenCalled();
    expect(c.ctx.poke).not.toHaveBeenCalled();
  });
  it("rejects a malformed state", async () => {
    const { ctx } = fake();
    await expect(run(ctx, "report_state", { state: { playing: "yes" } })).rejects.toThrow();
  });
  it("devices and transfer_playback trigger a burst", async () => {
    const { ctx } = fake();
    await run(ctx, "devices");
    expect(ctx.burst).toHaveBeenCalledTimes(1);
    await run(ctx, "transfer_playback", { deviceId: "x", play: true });
    expect(ctx.burst).toHaveBeenCalledTimes(2);
  });
});

describe("registry", () => {
  it("every api command in ipc.ts has a registry entry", () => {
    const src = readFileSync(new URL("../src/lib/ipc.ts", import.meta.url), "utf8");
    const names = [...src.matchAll(/invoke<[^>]*(?:<[^>]*>)?[^>]*>\(\s*"([a-z_]+)"/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(40);
    for (const n of names) expect(Object.hasOwn(registry, n), n).toBe(true);
  });
  it("has the new engine commands", () => {
    for (const n of ["engine_ready", "engine_gone", "access_token", "rename_device"]) expect(registry).toHaveProperty(n);
  });
});

describe("local controls go to the renderer", () => {
  it("toggle, next, prev, seek and volume emit engine-command and make no Web API call", async () => {
    const { ctx, events, calls } = fake();
    await run(ctx, "toggle_play");
    await run(ctx, "next");
    await run(ctx, "prev");
    await run(ctx, "seek", { positionMs: 1234 });
    await run(ctx, "set_volume", { volume: 40000 });
    expect(events.filter(([e]) => e === "engine-command").map(([, p]) => p)).toEqual([
      { op: "toggle" },
      { op: "next" },
      { op: "prev" },
      { op: "seek", value: 1234 },
      { op: "volume", value: 40000 },
    ]);
    expect(calls).toEqual([]);
    expect(ctx.settings.get().volume).toBe(40000);
  });
});

describe("remote controls use the Web API on the active device", () => {
  it("sends to device null and emits no engine-command", async () => {
    const { ctx, events, calls } = fake({ remote: true, playing: true });
    await run(ctx, "toggle_play");
    await run(ctx, "next");
    await run(ctx, "prev");
    await run(ctx, "seek", { positionMs: 5 });
    await run(ctx, "set_volume", { volume: 65535 });
    expect(calls).toEqual([["pauseOn", null], ["nextOn", null], ["previousOn", null], ["seekOn", null, 5], ["volumeOn", null, 100]]);
    expect(events.some(([e]) => e === "engine-command")).toBe(false);
    expect(ctx.poke).toHaveBeenCalled();
    expect(ctx.settings.get().volume).toBe(DEFAULT_SETTINGS.volume); // that was the other device's volume
  });
  it("reads the device's state after it accepted the command, even a failed one", async () => {
    let accept: () => void = () => {};
    const { ctx } = fake({ remote: true, api: { nextOn: () => new Promise<void>((r) => { accept = r; }), shuffleOn: async () => { throw new Error("x"); } } });
    const skipping = run(ctx, "next");
    await Promise.resolve();
    expect(ctx.sending).toHaveBeenCalledExactlyOnceWith(true); // a new song is expected
    expect(ctx.poke).not.toHaveBeenCalled();
    accept();
    await skipping;
    expect(ctx.poke).toHaveBeenCalledTimes(1);
    await expect(run(ctx, "set_shuffle", { on: true })).rejects.toBeTruthy();
    expect(ctx.poke).toHaveBeenCalledTimes(2);
  });
  it("shows the change at once, so the next press sends the opposite", async () => {
    vi.useFakeTimers({ now: 100_000 });
    try {
      const { ctx, calls, events } = fake({ remote: true });
      ctx.runtime.lastState = { playing: true, positionMs: 10_000, updatedAtMs: 95_000, durationMs: 200_000, volume: 5, shuffle: false, repeat: "off" } as PlayerState;
      const first = run(ctx, "toggle_play"); // not awaited: the device hasn't answered yet
      expect(events.at(-1)).toEqual(["player-state", expect.objectContaining({ playing: false, positionMs: 15_000, updatedAtMs: 100_000 })]);
      await run(ctx, "toggle_play");
      await first;
      await run(ctx, "toggle_play");
      expect(calls.map((c) => c[0])).toEqual(["pauseOn", "playOn", "pauseOn"]);
      await run(ctx, "seek", { positionMs: 50_000 });
      await run(ctx, "set_volume", { volume: 60_000 });
      await run(ctx, "set_repeat", { mode: "track" });
      expect(ctx.runtime.lastState).toMatchObject({ playing: false, positionMs: 50_000, volume: 60_000, repeat: "track" });
    } finally {
      vi.useRealTimers();
    }
  });
  it("commands arrive in the order they were given, even when one is slow or fails", async () => {
    const started: string[] = [];
    const finish: Record<string, (ok: boolean) => void> = {};
    const slow = (name: string) => () => new Promise<void>((res, rej) => {
      started.push(name);
      finish[name] = (ok) => (ok ? res() : rej(new Error("x")));
    });
    const { ctx } = fake({ remote: true, api: { pauseOn: slow("pause"), playOn: slow("play"), nextOn: slow("next") } });
    ctx.runtime.lastState = { playing: true, positionMs: 0, updatedAtMs: Date.now(), durationMs: 9e9, volume: 5 } as PlayerState;
    const tick = () => new Promise((r) => setTimeout(r, 0));
    const all = ["toggle_play", "toggle_play", "next"].map((c) => run(ctx, c).catch(() => {}));
    await tick();
    expect(started).toEqual(["pause"]);
    finish.pause(true);
    await tick();
    expect(started).toEqual(["pause", "play"]);
    finish.play(false);
    await tick();
    expect(started).toEqual(["pause", "play", "next"]);
    finish.next(true);
    await Promise.all(all);
  });
  it("a command that never finishes holds the next one for 3 s at most", async () => {
    vi.useFakeTimers();
    try {
      const { ctx, calls } = fake({ remote: true, api: { nextOn: () => new Promise(() => {}) } });
      void run(ctx, "next");
      const second = run(ctx, "prev");
      await vi.advanceTimersByTimeAsync(2_900);
      expect(calls.map((c) => c[0])).toEqual(["nextOn"]);
      await vi.advanceTimersByTimeAsync(200);
      await second;
      expect(calls.map((c) => c[0])).toEqual(["nextOn", "previousOn"]);
    } finally {
      vi.useRealTimers();
    }
  });
  it("takes the change back when the command fails, unless something newer is shown", async () => {
    const state = { playing: true, positionMs: 0, updatedAtMs: Date.now(), durationMs: 9e9, volume: 5, shuffle: false, repeat: "off" } as PlayerState;
    const failing = { remote: true, api: { shuffleOn: async () => { throw new Error("x"); } } };
    const a = fake(failing);
    a.ctx.runtime.lastState = state;
    await expect(run(a.ctx, "set_shuffle", { on: true })).rejects.toBeTruthy();
    expect(a.events.map(([, s]) => (s as PlayerState).shuffle)).toEqual([true, false]);
    const b = fake(failing);
    b.ctx.runtime.lastState = state;
    const p = run(b.ctx, "set_shuffle", { on: true });
    b.ctx.runtime.lastState = { ...state, title: "newer", shuffle: true };
    await expect(p).rejects.toBeTruthy();
    expect(b.ctx.runtime.lastState).toMatchObject({ title: "newer", shuffle: true });
  });
  it("toggle resumes when paused", async () => {
    const { ctx, calls } = fake({ remote: true, playing: false });
    await run(ctx, "toggle_play");
    expect(calls).toEqual([["playOn", null]]);
  });
});

describe("Web API only commands aim at the SDK device", () => {
  it("Liked Songs play as a whole, or as a list if Spotify refuses", async () => {
    const uris = Array.from({ length: 200 }, (_, i) => `spotify:track:${i}`);
    const whole = fake();
    await run(whole.ctx, "play_liked", { userId: "me", uris, startUri: uris[60] });
    expect(whole.calls).toEqual([["playOn", "dev1", { context_uri: "spotify:user:me:collection", offset: { uri: uris[60] } }]]);

    let first = true;
    const { ctx, calls } = fake({ api: { playOn: () => { if (first) { first = false; throw ApiError.http(400, ""); } } } });
    await run(ctx, "play_liked", { userId: "me", uris, startUri: uris[60] });
    expect((calls[1][2] as { uris: string[] }).uris).toEqual(uris.slice(41, 141));
    expect(ctx.runtime).toMatchObject({ listFrom: "spotify:collection:tracks" });

    const offline = fake({ api: { playOn: () => { throw ApiError.network("down"); } } });
    await expect(run(offline.ctx, "play_liked", { userId: "me", uris, startUri: null })).rejects.toMatch(/reach Spotify/);
    expect(offline.calls).toHaveLength(1);
  });
  it("a plain list counts as the page it was started from while one of its songs plays", async () => {
    const { ctx, events } = fake();
    const st = (trackUri: string, contextUri: string | null = null) => ({ playing: true, volume: 1, positionMs: 0, trackUri, contextUri });
    await run(ctx, "play_tracks", { uris: ["spotify:track:1", "spotify:track:2"], startUri: null, from: "spotify:playlist:pl" });
    const from = async (s: object) => { await run(ctx, "report_state", { state: s }); return (events.at(-1)![1] as PlayerState).contextUri; };
    expect(await from(st("spotify:track:2"))).toBe("spotify:playlist:pl");
    expect(await from(st("spotify:track:9"))).toBeNull();
    expect(await from(st("spotify:track:2", "spotify:album:al"))).toBe("spotify:album:al");
    expect(await from(st("spotify:track:2", "spotify:user:me:collection"))).toBe("spotify:collection:tracks");
    await run(ctx, "play_context", { contextUri: "spotify:album:x" });
    expect(await from(st("spotify:track:2"))).toBeNull();
  });
  it("play_context, play_tracks, shuffle and repeat", async () => {
    const { ctx, calls, events } = fake();
    await run(ctx, "play_context", { contextUri: "spotify:album:a", trackUri: "spotify:track:t" });
    await run(ctx, "play_tracks", { uris: ["spotify:track:1"], startUri: null });
    await run(ctx, "set_shuffle", { on: true });
    await run(ctx, "set_repeat", { mode: "track" });
    expect(calls).toEqual([
      ["playOn", "dev1", { context_uri: "spotify:album:a", offset: { uri: "spotify:track:t" } }],
      ["playOn", "dev1", { uris: ["spotify:track:1"] }],
      ["shuffleOn", "dev1", true],
      ["repeatOn", "dev1", "track"],
    ]);
    expect(events).toEqual([]);
  });
  describe("with Connect", () => {
    const next = (n: number) => Array.from({ length: n }, (_, i) => ({ uri: `spotify:track:${i}` }));
    const uris = (l: { uri: string }[]) => l.map((t) => t.uri);
    const start = (connect: () => { uri: string }[]) => fake({ tokens: { metadata: goodToken }, connect });

    it("shuffles without a Web API call or touching the playing song, and returns the first songs", async () => {
      const { ctx, calls } = start(() => next(80));
      const got = (await run(ctx, "shuffle_queue")) as { uri: string }[];
      expect(calls).toEqual([]);
      expect(got).toHaveLength(20);
      expect(uris(got)).not.toEqual(uris(next(20)));
    });
    it("moves songs without a Web API call", async () => {
      const { ctx, calls } = start(() => next(5));
      await run(ctx, "move_in_queue", { shown: uris(next(5)), moves: [[0, 3]] });
      expect(calls).toEqual([]);
      expect(await (ctx.connect.reorder as ReturnType<typeof vi.fn>).mock.results[0].value).toEqual([1, 2, 3, 0, 4].map((i) => `spotify:track:${i}`));
    });
    it("says so when the queue moved on, or there is nothing to shuffle", async () => {
      await expect(run(start(() => next(5).slice(1)).ctx, "move_in_queue", { shown: uris(next(5)), moves: [[0, 3]] })).rejects.toBe("The queue just changed. Try again.");
      await expect(run(start(() => next(1)).ctx, "shuffle_queue")).rejects.toBe("There is nothing to shuffle.");
    });
    it("refuses moves that make no sense", async () => {
      for (const moves of [[], [[0]], [[0, 9]], [[-1, 0]], [[0.5, 1]], "x", null])
        await expect(run(start(() => next(5)).ctx, "move_in_queue", { shown: uris(next(5)), moves })).rejects.toBe("Invalid moves.");
    });
    it("falls back to starting the songs again when Connect fails", async () => {
      const queue = next(6).slice(1).map((t) => ({ ...t, is_local: false }));
      const { ctx, calls } = fake({ tokens: { metadata: goodToken }, connect: () => { throw new ConnectError("no"); }, api: { queue: () => ({ currently_playing: { uri: "spotify:track:0" }, queue }) } });
      await run(ctx, "move_in_queue", { shown: uris(queue), moves: [[4, 0]] });
      expect(calls.find((c) => c[0] === "playOn")![2]).toMatchObject({ uris: [0, 5, 1, 2, 3, 4].map((i) => `spotify:track:${i}`) });
    });
  });
  describe("move_in_queue without the metadata sign-in", () => {
    const song = (i: number) => ({ uri: `spotify:track:${i}`, is_local: false, is_playable: true });
    const start = () => fake({ api: { queue: () => ({ currently_playing: song(0), queue: [song(9), song(1), song(2), song(3)] }) } });
    const shown = [9, 1, 2, 3].map((i) => `spotify:track:${i}`);
    it("starts the songs again in the new order, without the ones added by hand", async () => {
      const { ctx, calls } = start();
      await run(ctx, "add_to_queue", { uri: "spotify:track:9" });
      await run(ctx, "move_in_queue", { shown, moves: [[3, 1]] });
      expect(calls.find((c) => c[0] === "playOn")![2]).toMatchObject({ uris: [0, 3, 1, 2].map((i) => `spotify:track:${i}`) });
    });
    it("says what is needed to move those", async () => {
      const { ctx, calls } = start();
      await run(ctx, "add_to_queue", { uri: "spotify:track:9" });
      await expect(run(ctx, "move_in_queue", { shown, moves: [[0, 2]] })).rejects.toMatch(/Settings/);
      expect(calls.map((c) => c[0])).not.toContain("playOn");
    });
  });
  describe("shuffle_queue", () => {
    const song = (i: number) => ({ uri: `spotify:track:${i}`, is_local: false, is_playable: true });
    const songs = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => song(a + i));
    const page = (all: ReturnType<typeof song>[], size: number) => (offset: number) =>
      ({ items: all.slice(offset, offset + size), total: all.length, offset, limit: size, next: offset + size < all.length ? "more" : null });
    const sent = (calls: [string, ...unknown[]][]) => calls.find((c) => c[0] === "playOn")![2] as { uris: string[]; offset: object; position_ms: number };
    const start = (queue: unknown[], playback: object | null = null, api: Record<string, (...a: any[]) => unknown> = {}, remote = false) => {
      const f = fake({ playing: false, remote, api: { queue: () => ({ currently_playing: song(0), queue }), currentPlayback: () => playback, ...api } });
      f.ctx.runtime.lastState = { ...f.ctx.runtime.lastState!, trackUri: "spotify:track:0", positionMs: 47_000, durationMs: 200_000 };
      return f;
    };

    it("sends the playing song from where it is, then the queue in another order, in one request", async () => {
      const { ctx, calls } = start(songs(1, 9));
      await run(ctx, "shuffle_queue");
      expect(calls.map((c) => c[0])).toEqual(["queue", "playOn"]);
      expect(calls[1][1]).toBe("dev1");
      const body = sent(calls);
      expect(body).toMatchObject({ offset: { uri: "spotify:track:0" }, position_ms: 47_000 });
      expect(body.uris[0]).toBe("spotify:track:0");
      expect(body.uris).not.toEqual(songs(0, 9).map((s) => s.uri));
      expect([...body.uris].sort()).toEqual(songs(0, 9).map((s) => s.uri).sort());
    });
    it("goes to the device that is playing", async () => {
      const { ctx, calls } = start(songs(1, 5), null, {}, true);
      await run(ctx, "shuffle_queue");
      expect(calls.find((c) => c[0] === "playOn")![1]).toBeNull();
    });
    it("carries on with the album's later songs when the queue shown is full", async () => {
      const { ctx, calls } = start(songs(11, 31), { context: "spotify:album:al", shuffle_state: false },
        { albumTracks: (_id: string, offset: number) => page([...songs(1, 11), song(0), ...songs(11, 40)], 50)(offset) });
      await run(ctx, "shuffle_queue");
      expect([...sent(calls).uris].sort()).toEqual([song(0), ...songs(11, 40)].map((s) => s.uri).sort());
    });
    it("fills up to 100 songs from a playlist and from Liked Songs, in few requests", async () => {
      const shapes = {
        "spotify:playlist:pl": { playlistItems: (_id: string, offset: number) => ({ ...page(songs(0, 300), 100)(offset), items: page(songs(0, 300), 100)(offset).items.map((item) => ({ item: { ...item, type: "track", id: item.uri.split(":")[2] } })) }) },
        "spotify:user:me:collection": { savedTracks: (offset: number) => ({ ...page(songs(0, 474), 50)(offset), items: page(songs(0, 474), 50)(offset).items.map((track) => ({ track })) }) },
      };
      for (const [context, api] of Object.entries(shapes)) {
        const { ctx, calls } = start(songs(1, 21), { context, shuffle_state: true }, api);
        await run(ctx, "shuffle_queue");
        const { uris } = sent(calls);
        expect(uris.length).toBeGreaterThan(80);
        expect(uris.length).toBeLessThanOrEqual(100);
        expect(uris).toEqual(expect.arrayContaining(songs(0, 21).map((s) => s.uri)));
        expect(calls.length).toBeLessThanOrEqual(5);
      }
    });
    it("remembers a plain list, so shuffling again loses no song", async () => {
      const { ctx, calls } = start(songs(1, 21), { context: null, shuffle_state: false });
      await run(ctx, "play_tracks", { uris: songs(0, 60).map((s) => s.uri), startUri: null });
      calls.length = 0;
      await run(ctx, "shuffle_queue");
      expect(sent(calls).uris).toHaveLength(60);
      expect(ctx.runtime.list).toEqual(sent(calls).uris);
    });
    it("leaves songs added by hand in front, and doesn't play them twice", async () => {
      const { ctx, calls } = start([song(50), song(51), ...songs(1, 9), song(50)]);
      await run(ctx, "add_to_queue", { uri: "spotify:track:50" });
      await run(ctx, "add_to_queue", { uri: "spotify:track:51" });
      await run(ctx, "shuffle_queue");
      expect([...sent(calls).uris].sort()).toEqual(songs(0, 9).map((s) => s.uri).sort());
    });
    it("shuffles a song added by hand like any other once it has played", async () => {
      const { ctx, calls } = start([song(50), ...songs(1, 9)]);
      await run(ctx, "add_to_queue", { uri: "spotify:track:50" });
      for (const i of [50, 0]) await run(ctx, "report_state", { state: { playing: true, volume: 0, positionMs: 0, durationMs: 9, updatedAtMs: Date.now(), trackUri: `spotify:track:${i}` } });
      await run(ctx, "shuffle_queue");
      expect(sent(calls).uris).toContain("spotify:track:50");
    });
    it("still shuffles what it knows when the rest can't be read", async () => {
      const { ctx, calls } = start(songs(1, 21), null, { currentPlayback: () => { throw new ApiError("network", "offline"); } });
      await run(ctx, "shuffle_queue");
      expect(sent(calls).uris).toHaveLength(21);
    });
    it("changes nothing when the song changed meanwhile", async () => {
      const f = start(songs(1, 9), null, { queue: () => { f.ctx.runtime.lastState = { ...f.ctx.runtime.lastState!, trackUri: "spotify:track:1" }; return { currently_playing: song(0), queue: songs(1, 9) }; } });
      await expect(run(f.ctx, "shuffle_queue")).rejects.toBe("The queue just changed. Try again.");
      expect(f.calls.map((c) => c[0])).not.toContain("playOn");
    });
    it("says so when there is nothing to shuffle", async () => {
      await expect(run(start([song(1)]).ctx, "shuffle_queue")).rejects.toBe("There is nothing to shuffle.");
    });
  });
  it("says so while the player is starting", async () => {
    const { ctx } = fake({ engine: null });
    await expect(run(ctx, "play_context", { contextUri: "x" })).rejects.toBe("The player is still starting. Try again in a moment.");
    await expect(run(ctx, "toggle_play")).rejects.toBe("The player is still starting. Try again in a moment.");
  });
  it("refuses an empty track list", async () => {
    await expect(run(fake().ctx, "play_tracks", { uris: [] })).rejects.toBe("Nothing to play.");
  });
});

describe("the song from last time", () => {
  const song = "spotify:track:a";
  const state = (o: object = {}) => ({
    trackUri: song, title: "A", artists: [], album: null, albumUri: null, coverUrl: null, playing: false, positionMs: 61_000,
    durationMs: 200_000, volume: 5, shuffle: false, repeat: "off", updatedAtMs: 0, device: null, contextUri: null, ...o,
  });
  function restored(o: { state?: object; list?: string[]; listFrom?: string; api?: Record<string, (...a: unknown[]) => unknown>; remote?: boolean } = {}) {
    const f = fake({ remote: o.remote, api: { me: async () => ({ id: "u" }), ...o.api } });
    const s = state(o.state) as never;
    Object.assign(f.ctx.runtime, { lastState: s, localState: s, resume: true, list: o.list, listFrom: o.listFrom });
    f.ctx.last = { keep: vi.fn(), clear: vi.fn() };
    return f;
  }
  const commands = (f: ReturnType<typeof fake>) => f.calls.filter(([name]) => name !== "me");

  it("Play starts it where it was, from its playlist", async () => {
    const f = restored({ state: { contextUri: "spotify:playlist:p", shuffle: true, repeat: "context" } });
    await run(f.ctx, "toggle_play");
    expect(commands(f)).toEqual([
      ["playOn", "dev1", { context_uri: "spotify:playlist:p", offset: { uri: song }, position_ms: 61_000 }],
      ["shuffleOn", "dev1", true],
      ["repeatOn", "dev1", "context"],
    ]);
    expect(f.events).toEqual([["player-state", expect.objectContaining({ playing: true, positionMs: 61_000 })]]);
    // From then on the player has it.
    await run(f.ctx, "toggle_play");
    expect(f.events.at(-1)).toEqual(["engine-command", { op: "toggle" }]);
  });
  it("Liked Songs, a sorted list and a single song", async () => {
    const liked = restored({ state: { contextUri: LIKED } });
    await run(liked.ctx, "toggle_play");
    expect(commands(liked)[0][2]).toMatchObject({ context_uri: "spotify:user:u:collection" });
    const list = restored({ state: { contextUri: LIKED }, list: ["spotify:track:b", song], listFrom: LIKED });
    await run(list.ctx, "toggle_play");
    expect(commands(list)[0][2]).toEqual({ uris: ["spotify:track:b", song], offset: { uri: song }, position_ms: 61_000 });
    const single = restored();
    await run(single.ctx, "toggle_play");
    expect(commands(single)[0][2]).toEqual({ uris: [song], offset: { uri: song }, position_ms: 61_000 });
  });
  it("plays the song alone when its playlist is gone", async () => {
    const playOn = vi.fn(async (_d: unknown, body: unknown) => { if ((body as { context_uri?: string }).context_uri) throw ApiError.http(404, ""); });
    await run(restored({ state: { contextUri: "spotify:playlist:p" }, api: { playOn: playOn as never } }).ctx, "toggle_play");
    expect(playOn).toHaveBeenLastCalledWith("dev1", { uris: [song], offset: { uri: song }, position_ms: 61_000 });
  });
  it("Next starts it and goes on; Previous starts it from the beginning", async () => {
    const next = restored({ state: { contextUri: "spotify:album:x" } });
    await run(next.ctx, "next");
    expect(commands(next).map(([n]) => n)).toEqual(["playOn", "nextOn"]);
    const prev = restored({ state: { contextUri: "spotify:album:x" } });
    await run(prev.ctx, "prev");
    expect(commands(prev)).toEqual([["playOn", "dev1", expect.objectContaining({ position_ms: 0 })]]);
  });
  it("seeking, shuffle and repeat change what Play will do, without a request", async () => {
    const f = restored();
    await run(f.ctx, "seek", { positionMs: 9000 });
    await run(f.ctx, "set_shuffle", { on: true });
    await run(f.ctx, "set_repeat", { mode: "track" });
    expect(f.calls).toEqual([]);
    expect(f.ctx.runtime.lastState).toMatchObject({ positionMs: 9000, shuffle: true, repeat: "track" });
    await run(f.ctx, "toggle_play");
    expect(commands(f)[0][2]).toMatchObject({ position_ms: 9000 });
  });
  it("the empty player doesn't clear it; another song does", async () => {
    const f = restored();
    await run(f.ctx, "report_state", { state: { trackUri: null, playing: false, volume: 9, positionMs: 0 } });
    expect(f.ctx.runtime.lastState).toMatchObject({ trackUri: song, volume: 9 });
    expect(f.ctx.last!.keep).not.toHaveBeenCalled();
    await run(f.ctx, "report_state", { state: { trackUri: "spotify:track:b", playing: true, volume: 9, positionMs: 0 } });
    expect(f.ctx.runtime).toMatchObject({ resume: false, lastState: { trackUri: "spotify:track:b" } });
    expect(f.ctx.last!.keep).toHaveBeenCalledTimes(1);
  });
  it("can be tried again after a failure", async () => {
    let fails = true;
    const f = restored({ api: { playOn: async () => { if (fails) throw ApiError.network("x"); } } });
    await expect(run(f.ctx, "toggle_play")).rejects.toBe(OFFLINE);
    expect(f.ctx.runtime.lastState).toMatchObject({ playing: false, trackUri: song });
    fails = false;
    await run(f.ctx, "toggle_play");
    expect(f.calls.filter(([n]) => n === "playOn")).toHaveLength(2);
  });
  it("a device that is active elsewhere gets the buttons", async () => {
    const f = restored({ remote: true });
    await run(f.ctx, "next");
    expect(f.calls).toEqual([["nextOn", null]]);
  });
});

describe("report", () => {
  it("tells what is needed and nothing private", async () => {
    const { ctx } = fake({ tokens: { webapi: goodToken } });
    const log = new ErrorLog(() => Date.UTC(2026, 11, 26, 14, 3, 5));
    Object.assign(ctx, { log, about: () => ["LightSound 1.4.0"], api: { budget: new Budget() } });
    ctx.tokens.kept = () => false;
    await expect(run(ctx, "play_tracks", { uris: [] })).rejects.toBe("Nothing to play.");
    await run(ctx, "log_error", { message: "x is not a function" });
    const text = (await run(ctx, "report")) as string;
    expect(text).toContain("LightSound 1.4.0\nPlayer: ready\nSigned in: library (not stored: no keyring)\nRequests to Spotify in the last hour: 0 from you, 0 automatic\nSpotify's limits: none");
    expect(text).toMatch(/2026-12-26 14:03:05 play_tracks: Nothing to play\.\n2026-12-26 14:03:05 page: x is not a function$/);
    expect(text).not.toContain(ctx.settings.get().client_id);
  });
});

describe("budget", () => {
  function limited() {
    const budget = new Budget();
    budget.block(Date.now() + 3_600_000, "me/tracks");
    const f = vi.fn(async () => new Response("[true]"));
    const api = new WebApi({ accessToken: async () => "t" }, { budget, fetch: f as unknown as typeof fetch });
    const { ctx } = fake();
    (ctx as { api: WebApi }).api = api;
    return { ctx, f };
  }
  it("automatic library_contains is refused while rate-limited", async () => {
    const { ctx, f } = limited();
    await expect(run(ctx, "library_contains", { uris: ["a"], automatic: true })).rejects.toMatch(/limiting requests/);
    await expect(run(ctx, "queue", { automatic: true })).rejects.toMatch(/limiting requests/);
    expect(f).not.toHaveBeenCalled();
  });
  it("user library_contains still goes through while another address is limited", async () => {
    const { ctx, f } = limited();
    expect(await run(ctx, "library_contains", { uris: ["a"] })).toEqual([true]);
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("engine commands", () => {
  it("engine_ready and engine_gone track the device id", async () => {
    const { ctx } = fake({ engine: null });
    await run(ctx, "engine_ready", { deviceId: "abc" });
    expect(ctx.runtime.engineDeviceId).toBe("abc");
    expect(await run(ctx, "engine_status")).toEqual({ state: "ready" });
    await run(ctx, "engine_gone");
    expect(ctx.runtime.engineDeviceId).toBeNull();
    expect(await run(ctx, "engine_status")).toBeNull();
    await expect(run(ctx, "engine_ready", { deviceId: "" })).rejects.toBeTruthy();
  });
  it("access_token returns the Web API token", async () => {
    const { ctx } = fake();
    expect(await run(ctx, "access_token")).toBe("tok");
    expect(ctx.auth.accessToken).toHaveBeenCalledWith("webapi");
  });
});

describe("rename_device", () => {
  it("stores the cleaned name and announces the effective one", async () => {
    const { ctx, events } = fake();
    const s = (await run(ctx, "rename_device", { name: "  Desk " })) as Settings;
    expect(s.device_name).toBe("Desk");
    expect(events).toContainEqual(["device-renamed", { name: "Desk" }]);
    await run(ctx, "rename_device", { name: "" });
    expect(ctx.settings.get().device_name).toBeNull();
    expect(events.at(-1)).toEqual(["device-renamed", { name: "LightSound" }]);
    expect(ctx.restart).toHaveBeenCalledTimes(2);
  });
  it("rejects bad names without saving", async () => {
    const { ctx } = fake();
    await expect(run(ctx, "rename_device", { name: "a\nb" })).rejects.toMatch(/line breaks/);
    expect(ctx.settings.get().device_name).toBeNull();
    expect(ctx.restart).not.toHaveBeenCalled();
  });
  it("an unchanged name doesn't restart the app", async () => {
    const { ctx, events } = fake();
    await run(ctx, "rename_device", { name: "Desk" });
    await run(ctx, "rename_device", { name: " Desk " });
    expect(ctx.restart).toHaveBeenCalledTimes(1);
    expect(events.filter(([e]) => e === "device-renamed")).toHaveLength(1);
  });
});

describe("auth_status", () => {
  it("reflects tokens and scopes", async () => {
    expect(await run(fake().ctx, "auth_status")).toEqual({ hasClientId: true, streaming: false, streamingSaved: false, needsReconnect: false, library: false, keepsSignIn: true });
    const t = fake({ tokens: { webapi: { ...goodToken, scopes: ["user-read-email"] }, metadata: goodToken } });
    expect(await run(t.ctx, "auth_status")).toEqual({ hasClientId: true, streaming: true, streamingSaved: true, needsReconnect: true, library: true, keepsSignIn: true });
  });
});

describe("sign-in and settings", () => {
  it("save_client_id validates and stores", async () => {
    const { ctx } = fake();
    await expect(run(ctx, "save_client_id", { clientId: "nope" })).rejects.toMatch(/Client ID/);
    await run(ctx, "save_client_id", { clientId: " 11111111111111111111111111111111 " });
    expect(ctx.settings.get().client_id).toBe("11111111111111111111111111111111");
  });
  it("connect_library needs a Client ID, then stores the web token", async () => {
    const { ctx, stored } = fake();
    await run(ctx, "connect_library");
    expect(stored.webapi).toEqual(goodToken);
    ctx.settings.update({ client_id: null });
    await expect(run(ctx, "connect_library")).rejects.toBe("Add your Client ID first.");
  });
  it("connect_playback runs the metadata sign-in once", async () => {
    const { ctx, stored, events } = fake();
    await run(ctx, "connect_playback");
    expect(stored.metadata).toEqual(goodToken);
    expect(events).toContainEqual(["player-connected", null]);
    await run(ctx, "connect_playback");
    expect(ctx.signIn).toHaveBeenCalledTimes(1);
  });
  it("log_out forgets everything", async () => {
    const { ctx, stored, calls } = fake({ tokens: { webapi: goodToken, metadata: goodToken } });
    await run(ctx, "log_out");
    expect(stored).toEqual({});
    expect(calls).toEqual([["forget"]]);
    expect(ctx.meta.forget).toHaveBeenCalled();
    expect(ctx.settings.get().client_id).toBeNull();
    expect(ctx.runtime.engineDeviceId).toBeNull();
    expect(ctx.restart).toHaveBeenCalledTimes(1);
  });
  it("update_settings changes the close button", async () => {
    expect(((await run(fake().ctx, "update_settings", { closeToTray: true })) as Settings).close_to_tray).toBe(true);
  });
  it("update_settings takes only the offered cache limits", async () => {
    const { ctx } = fake();
    expect(((await run(ctx, "update_settings", { closeToTray: null, diskCacheMb: 300 })) as Settings).disk_cache_mb).toBe(300);
    for (const diskCacheMb of [0, 77, "300"]) await expect(run(ctx, "update_settings", { diskCacheMb })).rejects.toBeTruthy();
    expect(ctx.settings.get().disk_cache_mb).toBe(300);
    await run(ctx, "restart_app");
    expect(ctx.restart).toHaveBeenCalledTimes(1);
  });
  it("lyrics passes the track to the client", async () => {
    const { ctx } = fake();
    const q = { uri: "spotify:track:1", artist: "A", title: "T", album: "Al", durationMs: 1000 };
    expect(await run(ctx, "lyrics", q)).toEqual({ synced: null, plain: "la", instrumental: false });
    expect(ctx.lyrics.get).toHaveBeenCalledWith("spotify:track:1", "A", "T", "Al", 1000);
    await expect(run(ctx, "lyrics", {})).rejects.toBe("Invalid uri.");
  });
  it("later-task commands answer plainly", async () => {
    const { ctx } = fake();
    expect(await run(ctx, "check_update")).toEqual({ available: false });
    await run(ctx, "install_update");
    expect(ctx.updater.install).toHaveBeenCalledTimes(1);
  });
});

describe("metadata fallbacks", () => {
  const meta = { metadata: goodToken };
  const webPage = (items: unknown[]) => async () => ({ items, total: items.length, offset: 0, limit: 100, next: null });
  const webItem = { added_at: null, item: { type: "track", id: "w", name: "From web", uri: "spotify:track:w", duration_ms: 1, explicit: false, artists: [], album: null, is_playable: true, is_local: false } };

  it("artist_top_tracks needs the metadata sign-in", async () => {
    const { ctx } = fake();
    await expect(run(ctx, "artist_top_tracks", { id: "x" })).rejects.toBe("Playback is not connected yet.");
    expect(ctx.meta.artistTopTracks).not.toHaveBeenCalled();
  });
  it("artist_top_tracks reads the metadata service", async () => {
    const { ctx } = fake({ tokens: meta });
    expect(await run(ctx, "artist_top_tracks", { id: "x" })).toEqual([metaTrack]);
    expect(ctx.meta.artistTopTracks).toHaveBeenCalledWith("x");
  });
  it("a Web API page with tracks is used as is", async () => {
    const { ctx } = fake({ tokens: meta, api: { playlistItems: webPage([webItem]) } });
    const page = (await run(ctx, "playlist_tracks", { id: "p", offset: 0 })) as { items: { name: string }[] };
    expect(page.items.map((t) => t.name)).toEqual(["From web"]);
    expect(ctx.meta.playlistTracks).not.toHaveBeenCalled();
  });
  it("an empty later page continues from the metadata service", async () => {
    const { ctx } = fake({ tokens: meta, api: { playlistItems: webPage([]) } });
    expect(await run(ctx, "playlist_tracks", { id: "p", offset: 100 })).toMatchObject({ items: [metaTrack], offset: 100 });
    expect(ctx.meta.playlistTracks).toHaveBeenCalledWith("p", 100, 100);
  });
  it("an empty first page falls back to the metadata service", async () => {
    const { ctx } = fake({ tokens: meta, api: { playlistItems: webPage([]) } });
    expect(await run(ctx, "playlist_tracks", { id: "p", offset: 0 })).toMatchObject({ items: [metaTrack] });
    expect(ctx.meta.playlistTracks).toHaveBeenCalledWith("p", 0, 100);
  });
  it("an empty first page keeps the Web API page if the metadata service fails", async () => {
    const { ctx } = fake({ tokens: meta, api: { playlistItems: webPage([]) } });
    vi.mocked(ctx.meta.playlistTracks).mockRejectedValueOnce(new Error("boom"));
    expect(await run(ctx, "playlist_tracks", { id: "p", offset: 0 })).toMatchObject({ items: [], total: 0 });
  });
  it("an empty first page without the metadata sign-in asks to connect", async () => {
    const { ctx } = fake({ api: { playlistItems: webPage([]) } });
    await expect(run(ctx, "playlist_tracks", { id: "p", offset: 0 })).rejects.toBe("Playback is not connected yet.");
  });
  it("403/404 from the Web API reads that page from the metadata service", async () => {
    for (const status of [403, 404]) {
      const { ctx } = fake({ tokens: meta, api: { playlistItems: async () => { throw ApiError.http(status, ""); } } });
      expect(await run(ctx, "playlist_tracks", { id: "p", offset: 100 })).toMatchObject({ items: [metaTrack], offset: 100 });
      expect(ctx.meta.playlistTracks).toHaveBeenCalledWith("p", 100, 100);
    }
  });
  it("later pages of a playlist the metadata service listed skip the Web API", async () => {
    const { ctx, calls } = fake({ tokens: meta });
    vi.mocked(ctx.meta.hasPlaylist).mockReturnValue(true);
    expect(await run(ctx, "playlist_tracks", { id: "p", offset: 100 })).toMatchObject({ offset: 100 });
    expect(calls).toEqual([]);
  });
  it("total plays and monthly listeners need the metadata sign-in", async () => {
    const out = fake();
    await expect(run(out.ctx, "track_plays", { uris: ["u"] })).rejects.toBe("Playback is not connected yet.");
    await expect(run(out.ctx, "artist_listeners", { id: "x" })).rejects.toBe("Playback is not connected yet.");
    expect(out.ctx.meta.monthlyListeners).not.toHaveBeenCalled();
    const signedIn = fake({ tokens: meta });
    expect(await run(signedIn.ctx, "track_plays", { uris: ["u", "v"] })).toEqual([7, 7]);
    expect(await run(signedIn.ctx, "artist_listeners", { id: "x" })).toBe(46);
  });
  it("other Web API errors are not hidden", async () => {
    const { ctx } = fake({ tokens: meta, api: { playlistItems: async () => { throw ApiError.http(500, "x"); } } });
    await expect(run(ctx, "playlist_tracks", { id: "p", offset: 0 })).rejects.toMatch(/500/);
    expect(ctx.meta.playlistTracks).not.toHaveBeenCalled();
  });
});
