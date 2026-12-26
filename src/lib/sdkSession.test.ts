import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineCommand } from "./ipc";

const h = vi.hoisted(() => ({
  commandCb: null as null | ((c: EngineCommand) => void),
  renamedCb: null as null | ((name: string) => void),
  stopped: 0,
  started: [] as [string, number][],
  deps: null as null | import("./sdk").SdkDeps,
}));
vi.mock("./ipc", () => ({
  api: {
    getSettings: async () => ({ device_name: null, volume: 12345 }),
    accessToken: async () => "t", reportState: async () => {}, engineReady: async () => {}, engineGone: async () => {},
  },
  events: {
    onEngineCommand: async (cb: (c: EngineCommand) => void) => { h.commandCb = cb; return () => {}; },
    onDeviceRenamed: async (cb: (name: string) => void) => { h.renamedCb = cb; return () => {}; },
  },
}));
vi.mock("./sdk", () => ({
  loadSdk: async () => ({}),
  waitForNetwork: async () => {},
  SdkPlayer: class {
    constructor(deps: import("./sdk").SdkDeps) { h.deps = deps; }
    async start(name: string, v: number) { h.started.push([name, v]); }
    async apply() {}
    stop() { h.stopped++; }
  },
}));

import { startSdkSession } from "./sdkSession";
import { player } from "./player.svelte";
import { engine } from "./engine.svelte";

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("startSdkSession volume", () => {
  beforeEach(() => { (globalThis as { window?: unknown }).window = { lightsound: {} }; h.started = []; });
  afterEach(() => { delete (globalThis as { window?: unknown }).window; });

  it("player bar starts at the saved volume", async () => {
    const stop = startSdkSession();
    await flush();
    expect(player.state.volume).toBe(12345);
    expect(h.started).toEqual([["LightSound", 12345]]);
    stop();
  });

  it("volume command updates the bar before any SDK state", async () => {
    const stop = startSdkSession();
    await flush();
    h.commandCb!({ op: "volume", value: 0 });
    expect(player.state.volume).toBe(0);
    h.commandCb!({ op: "volume", value: 40000 });
    expect(player.state.volume).toBe(40000);
    stop();
  });
});

describe("startSdkSession Widevine", () => {
  beforeEach(() => { (globalThis as { window?: unknown }).window = { lightsound: {} }; h.started = []; engine.status = null; });
  afterEach(() => { delete (globalThis as { window?: unknown }).window; });

  it("no Widevine: the player shows why and doesn't start", async () => {
    const msg = "This version of Microsoft Edge WebView2 (158.0.4370.45) can't play Spotify.";
    startSdkSession(async () => ({ ok: false, message: msg }));
    await flush();
    expect(h.started).toEqual([]);
    expect(engine.status).toEqual({ state: "error", message: msg });
  });

  it("Widevine present: the player starts", async () => {
    startSdkSession(async () => ({ ok: true }));
    await flush();
    expect(h.started).toEqual([["LightSound", 12345]]);
  });
});

describe("startSdkSession rename", () => {
  beforeEach(() => { (globalThis as { window?: unknown }).window = { lightsound: {} }; h.stopped = 0; });
  afterEach(() => { delete (globalThis as { window?: unknown }).window; });

  it("a rename disconnects the player before the app restarts", async () => {
    startSdkSession();
    await flush();
    h.renamedCb!("Kitchen");
    expect(h.stopped).toBe(1);
  });
});

describe("startSdkSession in the tray", () => {
  const g = globalThis as { window?: unknown; document?: unknown };
  afterEach(() => { delete g.window; delete g.document; });
  const state = (positionMs: number) => ({ trackUri: "a", title: "t", artists: [], album: null, albumUri: null, coverUrl: null,
    playing: true, positionMs, durationMs: 9000, volume: 1, shuffle: false, repeat: "off" as const, updatedAtMs: 0, device: null, contextUri: null });

  it("a first song wakes the hidden page until it plays (Windows)", () => {
    const wakePage = vi.fn();
    g.window = { lightsound: { wakePage } };
    g.document = { hidden: true };
    startSdkSession();
    h.deps!.state(state(0));
    expect(wakePage.mock.calls).toEqual([[true]]);
    h.deps!.state(state(1247));
    expect(wakePage.mock.calls).toEqual([[true], [false]]);
  });

  it("nothing to wake on Linux", () => {
    g.window = { lightsound: {} };
    g.document = { hidden: true };
    startSdkSession();
    expect(() => h.deps!.state(state(0))).not.toThrow();
  });
});

import { isPositionOnly } from "./sdkSession";
describe("isPositionOnly", () => {
  const s = (o = {}) => ({ trackUri: "a", title: "t", artists: [], album: null, albumUri: null, coverUrl: null, playing: true,
    positionMs: 1000, durationMs: 9, volume: 1, shuffle: false, repeat: "off" as const, updatedAtMs: 10_000, device: null, contextUri: null, ...o });
  it("skips a tick that matches elapsed time", () => expect(isPositionOnly(s(), s({ positionMs: 3000, updatedAtMs: 12_000 }))).toBe(true));
  it("sends a seek", () => expect(isPositionOnly(s(), s({ positionMs: 9000, updatedAtMs: 12_000 }))).toBe(false));
  it("sends a playhead that fell behind while the song was loading", () =>
    expect(isPositionOnly(s({ positionMs: 0 }), s({ positionMs: 0, updatedAtMs: 10_800 }))).toBe(false));
  it("sends a pause", () => expect(isPositionOnly(s(), s({ playing: false }))).toBe(false));
  it("sends a first state", () => expect(isPositionOnly(null, s())).toBe(false));
});
