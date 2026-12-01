import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineCommand } from "./ipc";

const h = vi.hoisted(() => ({
  commandCb: null as null | ((c: EngineCommand) => void),
  renamedCb: null as null | ((name: string) => void),
  stopped: 0,
  started: [] as [string, number][],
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
  SdkPlayer: class {
    async start(name: string, v: number) { h.started.push([name, v]); }
    async apply() {}
    stop() { h.stopped++; }
  },
}));

import { startSdkSession } from "./sdkSession";
import { player } from "./player.svelte";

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

describe("startSdkSession rename", () => {
  beforeEach(() => { (globalThis as { window?: unknown }).window = { lightsound: {} }; h.stopped = 0; });
  afterEach(() => { delete (globalThis as { window?: unknown }).window; });

  it("a rename stops the player and reloads the page so the SDK starts fresh", async () => {
    const reload = vi.fn();
    startSdkSession(reload);
    await flush();
    h.renamedCb!("Kitchen");
    expect(h.stopped).toBe(1);
    await flush();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

import { isPositionOnly } from "./sdkSession";
describe("isPositionOnly", () => {
  const s = (o = {}) => ({ trackUri: "a", title: "t", artists: [], album: null, albumUri: null, coverUrl: null, playing: true,
    positionMs: 1000, durationMs: 9, volume: 1, shuffle: false, repeat: "off" as const, updatedAtMs: 10_000, device: null, ...o });
  it("skips a tick that matches elapsed time", () => expect(isPositionOnly(s(), s({ positionMs: 3000, updatedAtMs: 12_000 }))).toBe(true));
  it("sends a seek", () => expect(isPositionOnly(s(), s({ positionMs: 9000, updatedAtMs: 12_000 }))).toBe(false));
  it("sends a pause", () => expect(isPositionOnly(s(), s({ playing: false }))).toBe(false));
  it("sends a first state", () => expect(isPositionOnly(null, s())).toBe(false));
});
