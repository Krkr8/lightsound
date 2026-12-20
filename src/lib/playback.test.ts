import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ calls: [] as [string, number][], fail: false }));
vi.mock("./ipc", () => {
  const call = (name: string) => async (v: number) => {
    h.calls.push([name, v]);
    if (h.fail) throw new Error("no");
  };
  return { api: { setVolume: call("volume"), seek: call("seek") } };
});

import { changeVolume, MAX_VOL, seekBy, seekTo, showState } from "./playback";
import { emptyState, player } from "./player.svelte";

let clock = Date.now();
beforeEach(() => {
  vi.useFakeTimers({ now: (clock += 60_000) }); // the throttles live as long as the module
  h.calls = [];
  h.fail = false;
  player.state = { ...emptyState(), trackUri: "t", playing: true, positionMs: 60_000, durationMs: 200_000, volume: 30_000, updatedAtMs: Date.now() };
  player.now = Date.now();
});
afterEach(async () => {
  await vi.advanceTimersByTimeAsync(5000);
  vi.useRealTimers();
});

describe("volume", () => {
  it("moves at once and sends at most ten a second, ending with the last", async () => {
    for (let i = 1; i <= 20; i++) {
      changeVolume(30_000 + i);
      expect(player.state.volume).toBe(30_000 + i);
      await vi.advanceTimersByTimeAsync(10);
    }
    await vi.advanceTimersByTimeAsync(200);
    expect(h.calls.length).toBeLessThanOrEqual(4);
    expect(h.calls.at(-1)).toEqual(["volume", 30_020]);
  });
  it("sends nothing when it is already there (a key held at full volume)", () => {
    changeVolume(MAX_VOL + 9);
    for (let i = 0; i < 30; i++) changeVolume(MAX_VOL + 9);
    expect(h.calls).toEqual([["volume", MAX_VOL]]);
  });
  it("goes back when it can't be changed", async () => {
    h.fail = true;
    changeVolume(50_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(player.state.volume).toBe(30_000);
  });
});

describe("seek", () => {
  it("shows the new position at once, inside the song", () => {
    seekTo(90_000);
    expect(player.position).toBe(90_000);
    seekTo(900_000);
    expect(player.position).toBe(200_000);
  });
  it("quick steps add up even if the player still reports the old position", async () => {
    for (let i = 0; i < 3; i++) {
      seekBy(5000);
      player.state = { ...player.state, positionMs: 60_000, updatedAtMs: Date.now() };
    }
    await vi.advanceTimersByTimeAsync(300);
    expect(h.calls).toEqual([["seek", 65_000], ["seek", 75_000]]);
  });
  it("a held key on another device sends two a second", async () => {
    player.state = { ...player.state, device: "Phone" };
    for (let i = 0; i < 60; i++) {
      seekBy(1000);
      await vi.advanceTimersByTimeAsync(33);
    }
    expect(h.calls.length).toBeLessThanOrEqual(5);
  });
  it("does nothing without a song", () => {
    player.state = emptyState();
    seekBy(5000);
    expect(h.calls).toEqual([]);
  });
});

describe("a report that is older than the last seek", () => {
  const report = (positionMs: number, over = {}) => ({ ...player.state, positionMs, updatedAtMs: Date.now(), ...over });
  it("doesn't move the bar back; the player's answer to the last seek does count", async () => {
    seekTo(65_000);
    seekTo(70_000);
    await vi.advanceTimersByTimeAsync(100);
    showState(report(65_000, { shuffle: true }));
    expect(player.state).toMatchObject({ positionMs: 70_100, shuffle: true });
    await vi.advanceTimersByTimeAsync(100);
    showState(report(70_050));
    expect(player.state.positionMs).toBe(70_050);
    await vi.advanceTimersByTimeAsync(2000);
    expect(player.state.positionMs).toBe(70_050);
  });
  it("counts after a second if nothing newer came (the seek didn't happen)", async () => {
    seekTo(120_000);
    showState(report(61_000));
    expect(player.state.positionMs).toBe(120_000);
    await vi.advanceTimersByTimeAsync(1100);
    expect(player.state.positionMs).toBe(61_000);
  });
  it("another song, or no recent seek, shows at once", async () => {
    seekTo(120_000);
    showState(report(0, { trackUri: "next" }));
    expect(player.state).toMatchObject({ trackUri: "next", positionMs: 0 });
    await vi.advanceTimersByTimeAsync(1100);
    showState(report(5_000));
    expect(player.state.positionMs).toBe(5_000);
  });
});
