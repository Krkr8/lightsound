import { describe, expect, it, vi } from "vitest";
import { SdkPlayer, waitForNetwork, type SdkDeps } from "./sdk";
import { sliderGain } from "./sdkState";
import type { EngineStatus, PlayerState } from "./ipc";

class FakePlayer {
  static all: FakePlayer[] = [];
  listeners = new Map<string, (p: unknown) => void>();
  calls: [string, ...unknown[]][] = [];
  constructor(public opts: { name: string; volume: number; getOAuthToken: (cb: (t: string) => void) => void }) {
    FakePlayer.all.push(this);
  }
  addListener(ev: string, cb: (p: unknown) => void) { this.listeners.set(ev, cb); return true; }
  async connect() { this.calls.push(["connect"]); return true; }
  disconnect() { this.calls.push(["disconnect"]); }
  async setVolume(v: number) { this.calls.push(["setVolume", v]); }
  async togglePlay() { this.calls.push(["togglePlay"]); }
  async nextTrack() { this.calls.push(["nextTrack"]); }
  async previousTrack() { this.calls.push(["previousTrack"]); }
  async seek(ms: number) { this.calls.push(["seek", ms]); }
  fire(ev: string, payload?: unknown) { this.listeners.get(ev)?.(payload); }
}

function make() {
  FakePlayer.all = [];
  const log = { ready: [] as string[], gone: 0, states: [] as PlayerState[], statuses: [] as EngineStatus[] };
  const deps: SdkDeps = {
    load: async () => ({ Player: FakePlayer as unknown as SdkDeps["load"] extends () => Promise<infer T> ? T extends { Player: infer P } ? P : never : never }),
    token: async () => "tok",
    ready: (id) => log.ready.push(id),
    gone: () => { log.gone++; },
    state: (s) => log.states.push(s),
    status: (s) => log.statuses.push(s),
    now: () => 1000,
  };
  return { sdk: new SdkPlayer(deps), log };
}

describe("SdkPlayer", () => {
  it("starts a player with the name and the volume as gain, and reports ready", async () => {
    const { sdk, log } = make();
    await sdk.start("LightSound", 32767);
    const p = FakePlayer.all[0];
    expect(p.opts.name).toBe("LightSound");
    expect(p.opts.volume).toBe(sliderGain(32767));
    expect(p.calls).toContainEqual(["connect"]);
    expect(log.statuses.at(-1)).toEqual({ state: "starting" });
    p.fire("ready", { device_id: "dev1" });
    expect(log.ready).toEqual(["dev1"]);
    expect(log.statuses.at(-1)).toEqual({ state: "ready" });
    p.fire("not_ready");
    expect(log.gone).toBe(1);
  });

  it("apply maps engine commands to SDK calls", async () => {
    const { sdk } = make();
    await sdk.start("LightSound", 0);
    const p = FakePlayer.all[0];
    await sdk.apply({ op: "toggle" });
    await sdk.apply({ op: "next" });
    await sdk.apply({ op: "prev" });
    await sdk.apply({ op: "seek", value: 9000 });
    await sdk.apply({ op: "volume", value: 65535 });
    expect(p.calls.slice(1)).toEqual([["togglePlay"], ["nextTrack"], ["previousTrack"], ["seek", 9000], ["setVolume", 1]]);
  });

  it("maps SDK state events to the player state, with the current volume", async () => {
    const { sdk, log } = make();
    await sdk.start("LightSound", 40000);
    FakePlayer.all[0].fire("player_state_changed", {
      paused: false, position: 5, duration: 100, shuffle: false, repeat_mode: 2,
      track_window: { current_track: { uri: "spotify:track:x", name: "N", artists: [], album: { name: "A", uri: "spotify:album:a", images: [] } } },
    });
    expect(log.states.at(-1)).toMatchObject({ trackUri: "spotify:track:x", repeat: "track", volume: 40000, updatedAtMs: 1000, playing: true });
    FakePlayer.all[0].fire("player_state_changed", null);
    expect(log.states.at(-1)).toMatchObject({ trackUri: null, volume: 40000 });
  });

  it("turns SDK errors into status messages", async () => {
    const { sdk, log } = make();
    await sdk.start("LightSound", 0);
    const p = FakePlayer.all[0];
    p.fire("account_error", { message: "x" });
    expect(log.statuses.at(-1)).toEqual({ state: "error", message: "Spotify Premium is required to play music." });
    p.fire("authentication_error", { message: "x" });
    expect(log.statuses.at(-1)).toEqual({ state: "error", message: "Spotify rejected the player's sign-in. Reconnect your library in Settings." });
    p.fire("initialization_error", { message: "no drm" });
    expect(log.statuses.at(-1)).toEqual({ state: "error", message: "The player failed to start (no drm)." });
    const n = log.statuses.length;
    p.fire("playback_error", { message: "blip" });
    expect(log.statuses).toHaveLength(n);
  });

  it("stop disconnects and reports gone", async () => {
    const { sdk, log } = make();
    await sdk.start("LightSound", 0);
    FakePlayer.all[0].fire("ready", { device_id: "d" });
    sdk.stop();
    expect(FakePlayer.all[0].calls).toContainEqual(["disconnect"]);
    expect(log.gone).toBe(1);
  });

  it("keeps trying to load the player until it works", async () => {
    const { log } = make();
    let tries = 0;
    const waits: number[] = [];
    const sdk = new SdkPlayer({
      load: async () => { if (tries++ < 2) throw new Error("Could not load Spotify's player"); return { Player: FakePlayer as never }; },
      token: async () => "t", ready: () => {}, gone: () => {}, state: () => {}, now: () => 0,
      status: (s) => log.statuses.push(s),
      wait: async (n) => { waits.push(n); },
    });
    await sdk.start("LightSound", 0);
    expect(waits).toEqual([0, 1]);
    expect(log.statuses.slice(-2)).toEqual([
      { state: "error", message: "The player failed to start (Could not load Spotify's player). Trying again…" },
      { state: "starting" },
    ]);
    expect(FakePlayer.all).toHaveLength(1);
  });

  it("stops trying once it is stopped", async () => {
    const { log } = make();
    const load = vi.fn(async () => { throw new Error("offline"); });
    const sdk: SdkPlayer = new SdkPlayer({
      load, token: async () => "t", ready: () => {}, gone: () => {}, state: () => {}, now: () => 0,
      status: (s) => log.statuses.push(s), wait: async () => sdk.stop(),
    });
    await sdk.start("LightSound", 0);
    expect(load).toHaveBeenCalledTimes(1);
    expect(FakePlayer.all).toHaveLength(0);
  });

  it("hands the SDK a fresh token on request", async () => {
    const { sdk } = make();
    await sdk.start("LightSound", 0);
    const cb = vi.fn();
    FakePlayer.all[0].opts.getOAuthToken(cb);
    await new Promise((r) => setTimeout(r, 0));
    expect(cb).toHaveBeenCalledWith("tok");
  });
});

describe("waitForNetwork", () => {
  it("ends when the network is back, or after a growing delay", async () => {
    vi.useFakeTimers();
    const target = new EventTarget();
    vi.stubGlobal("window", target);
    try {
      let done = 0;
      void waitForNetwork(0).then(() => done++);
      target.dispatchEvent(new Event("online"));
      await vi.advanceTimersByTimeAsync(0);
      expect(done).toBe(1);
      void waitForNetwork(9).then(() => done++);
      await vi.advanceTimersByTimeAsync(59_000);
      expect(done).toBe(1);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(done).toBe(2);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});
