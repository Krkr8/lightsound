import { afterEach, beforeEach, expect, test, vi } from "vitest";

const api = vi.hoisted(() => ({ recentlyPlayed: vi.fn(), topArtists: vi.fn(), topTracks: vi.fn() }));
vi.mock("./ipc", () => ({ api }));
import { HISTORY_FRESH_MS, HomeStore } from "./home.svelte";

const settle = () => new Promise<void>((r) => queueMicrotask(() => queueMicrotask(() => queueMicrotask(r))));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  api.recentlyPlayed.mockReset().mockResolvedValue([{ played_at: "1" }]);
  api.topArtists.mockReset().mockResolvedValue([{ id: "a" }]);
  api.topTracks.mockReset().mockResolvedValue([{ id: "t" }]);
});
afterEach(() => vi.useRealTimers());

test("Home and the library share one request for the play history", async () => {
  const s = new HomeStore();
  s.load();
  expect(await s.recentlyPlayed()).toEqual([{ played_at: "1" }]);
  s.load();
  expect(api.recentlyPlayed).toHaveBeenCalledTimes(1);
  expect(api.topArtists).toHaveBeenCalledTimes(1);
});

test("songs played since show up when a page opens again later", async () => {
  const s = new HomeStore();
  s.load();
  await settle();
  api.recentlyPlayed.mockResolvedValue([{ played_at: "2" }]);
  vi.setSystemTime(Date.now() + HISTORY_FRESH_MS);
  s.load();
  await settle();
  expect(api.recentlyPlayed).toHaveBeenLastCalledWith(Date.parse("1"));
  expect(s.history).toEqual([{ played_at: "2" }, { played_at: "1" }]);
  expect(api.topTracks).toHaveBeenCalledTimes(1);
});

test("shelves that failed (started offline) load the next time Home opens", async () => {
  for (const f of Object.values(api)) f.mockRejectedValueOnce(new Error("offline"));
  const s = new HomeStore();
  s.load();
  await settle();
  expect(s.history).toEqual([]);
  s.load();
  await settle();
  expect([s.history.length, s.topArtists.length, s.topTracks.length]).toEqual([1, 1, 1]);
});

test("the top lists are asked for again after 12 hours", async () => {
  const s = new HomeStore();
  s.load();
  await settle();
  vi.setSystemTime(Date.now() + 11 * 3_600_000);
  s.load();
  expect(api.topArtists).toHaveBeenCalledTimes(1);
  vi.setSystemTime(Date.now() + 2 * 3_600_000);
  s.load();
  await settle();
  expect(api.topArtists).toHaveBeenCalledTimes(2);
  expect(api.topTracks).toHaveBeenCalledTimes(2);
});
