import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { dispatch } from "./bridge";
import { registry, type Ctx } from "./commands";
import { Budget } from "./budget";
import { ApiError, WebApi } from "./webapi";
import type { PlayerState } from "./models";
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
      trackPlays: vi.fn(async (uris: string[]) => uris.map(() => 7)),
      monthlyListeners: vi.fn(async () => 46),
      forget: vi.fn(),
    },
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
  it("says so while the player is starting", async () => {
    const { ctx } = fake({ engine: null });
    await expect(run(ctx, "play_context", { contextUri: "x" })).rejects.toBe("The player is still starting. Try again in a moment.");
    await expect(run(ctx, "toggle_play")).rejects.toBe("The player is still starting. Try again in a moment.");
  });
  it("refuses an empty track list", async () => {
    await expect(run(fake().ctx, "play_tracks", { uris: [] })).rejects.toBe("Nothing to play.");
  });
});

describe("budget", () => {
  function limited() {
    const budget = new Budget();
    budget.block(Date.now() + 3_600_000);
    const f = vi.fn(async () => new Response("[true]"));
    const api = new WebApi({ accessToken: async () => "t" }, { budget, fetch: f as unknown as typeof fetch });
    const { ctx } = fake();
    (ctx as { api: WebApi }).api = api;
    return { ctx, f };
  }
  it("automatic library_contains is refused while rate-limited", async () => {
    const { ctx, f } = limited();
    await expect(run(ctx, "library_contains", { uris: ["a"], automatic: true })).rejects.toMatch(/rate limiting/);
    await expect(run(ctx, "queue", { automatic: true })).rejects.toMatch(/rate limiting/);
    expect(f).not.toHaveBeenCalled();
  });
  it("user library_contains still goes through while rate-limited", async () => {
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
    expect(await run(fake().ctx, "auth_status")).toEqual({ hasClientId: true, streaming: false, streamingSaved: false, needsReconnect: false, library: false });
    const t = fake({ tokens: { webapi: { ...goodToken, scopes: ["user-read-email"] }, metadata: goodToken } });
    expect(await run(t.ctx, "auth_status")).toEqual({ hasClientId: true, streaming: true, streamingSaved: true, needsReconnect: true, library: true });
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
  it("update_settings ignores engine", async () => {
    const { ctx } = fake();
    const s = (await run(ctx, "update_settings", { engine: "librespot", closeToTray: true })) as Settings;
    expect(s.close_to_tray).toBe(true);
    expect(s.engine).toBe("browser");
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
