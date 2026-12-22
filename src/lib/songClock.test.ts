import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { followSong, nextSecond } from "./songClock";
import { emptyState, positionAt } from "./player.svelte";

const T0 = 1_000_000;
const song = { ...emptyState(), trackUri: "spotify:track:a", playing: true, positionMs: 10_300, durationMs: 200_000, updatedAtMs: T0 };

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(T0); });
afterEach(() => vi.useRealTimers());

test("ticks once per second of the song, right as the shown time changes", () => {
  const seen: number[] = [];
  const stop = followSong(song, nextSecond, () => seen.push(positionAt(song, Date.now())));
  vi.advanceTimersByTime(3_000);
  expect(seen.map((p) => Math.floor(p / 1000))).toEqual([11, 12, 13]);
  for (const p of seen) expect(p % 1000).toBeLessThan(50);
  stop();
  vi.advanceTimersByTime(3_000);
  expect(seen).toHaveLength(3);
});

test("a paused song needs no timer", () => {
  followSong({ ...song, playing: false }, nextSecond, () => {});
  expect(vi.getTimerCount()).toBe(0);
});

test("stops at the end of the song", () => {
  const tick = vi.fn();
  followSong({ ...song, positionMs: 198_500 }, nextSecond, tick);
  vi.advanceTimersByTime(60_000);
  expect(tick).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});

test("sleeps until the next target and ends when there is none", () => {
  const lines = [12_000, 20_000];
  const at: number[] = [];
  followSong(song, (p) => lines.find((l) => l > p) ?? null, () => at.push(positionAt(song, Date.now())));
  vi.advanceTimersByTime(30_000);
  expect(at).toHaveLength(2);
  expect(at[0]).toBeGreaterThanOrEqual(12_000);
  expect(at[0]).toBeLessThan(12_050);
  expect(at[1]).toBeLessThan(20_050);
  expect(vi.getTimerCount()).toBe(0);
});
