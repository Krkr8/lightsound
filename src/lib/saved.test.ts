import { OFFLINE } from "../../core/webapi";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const api = vi.hoisted(() => ({
  me: vi.fn(), myPlaylists: vi.fn(), savedAlbums: vi.fn(), savedTracks: vi.fn(), followedArtists: vi.fn(),
  recentlyPlayed: vi.fn(), topArtists: vi.fn(), topTracks: vi.fn(), libraryContains: vi.fn(),
}));
vi.mock("./ipc", () => ({ api }));
import { kept, listMark, saved, savedFirst } from "./saved";
import { addPlays, HomeStore } from "./home.svelte";
import { LikesStore, likes } from "./likes.svelte";
import { LIBRARY_FRESH_MS, LibraryStore } from "./library.svelte";

/** Stands in for IndexedDB, which Node doesn't have (the real one is checked in the preview). */
const disk = new Map<string, { at: number; value: unknown }>();
beforeEach(() => {
  vi.useFakeTimers();
  disk.clear();
  for (const f of Object.values(api)) f.mockReset();
  vi.spyOn(saved, "get").mockImplementation(async (k: string) => (structuredClone(disk.get(k)) as never) ?? null);
  vi.spyOn(saved, "put").mockImplementation(async (k: string, value: unknown) => void disk.set(k, structuredClone({ at: Date.now(), value })));
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
const settle = () => vi.advanceTimersByTimeAsync(0);
const value = (k: string) => disk.get(k)?.value;

test("without IndexedDB nothing is kept and nothing breaks", async () => {
  vi.restoreAllMocks();
  await saved.put("a", 1);
  expect(await saved.get("a")).toBeNull();
  await saved.clear();
});

describe("kept", () => {
  test("asks again only once the answer is old", async () => {
    const load = vi.fn(async () => load.mock.calls.length);
    expect(await kept("k", 1000, load)).toBe(1);
    expect(await kept("k", 1000, load)).toBe(1);
    vi.advanceTimersByTime(1000);
    expect(await kept("k", 1000, load)).toBe(2);
    expect(value("k")).toBe(2);
  });
  test("an old answer beats no connection, but not a refusal", async () => {
    disk.set("k", { at: 0, value: "old" });
    expect(await kept("k", 1, () => Promise.reject(OFFLINE))).toBe("old");
    await expect(kept("k", 1, () => Promise.reject("Spotify returned 404"))).rejects.toBe("Spotify returned 404");
  });
});

describe("savedFirst", () => {
  test("shows the old answer, then the new one only if it differs", async () => {
    disk.set("k", { at: 0, value: [1] });
    const show = vi.fn();
    await savedFirst("k", async () => { await settle(); return [1]; }, show);
    expect(show.mock.calls).toEqual([[[1]]]);
    await savedFirst("k", async () => { await settle(); return [1, 2]; }, show);
    expect(show.mock.calls.slice(1)).toEqual([[[1]], [[1, 2]]]);
    expect(value("k")).toEqual([1, 2]);
  });
  test("a slow disk can't put the old answer over the new one", async () => {
    let read!: (v: unknown) => void;
    vi.mocked(saved.get).mockReturnValueOnce(new Promise((r) => { read = r as never; }));
    const show = vi.fn();
    const all = savedFirst("k", async () => "new", show);
    await settle();
    read({ at: 0, value: "old" });
    await all;
    expect(show.mock.calls).toEqual([["new"]]);
  });
  test("keeps showing the old answer when asking fails", async () => {
    disk.set("k", { at: 0, value: "old" });
    const show = vi.fn();
    await expect(savedFirst("k", () => Promise.reject("offline"), show)).rejects.toBe("offline");
    expect(show.mock.calls).toEqual([["old"]]);
  });
});

test("a list's mark changes with anything added or removed", () => {
  const a = { added_at: "1", uri: "a" };
  expect(new Set([listMark(2, a), listMark(1, a), listMark(2, { ...a, uri: "b" }), listMark(2, { ...a, added_at: "2" }), listMark(0, undefined)]).size).toBe(5);
});

describe("play history", () => {
  const play = (n: number) => ({ played_at: new Date(n * 60_000).toISOString() }) as never;
  const many = (from: number, n: number) => Array.from({ length: n }, (_, i) => play(from - i));
  test("adds what was played since in front, up to 50", () => {
    expect(addPlays(many(50, 50), many(52, 2))).toEqual(many(52, 50));
    expect(addPlays(many(50, 50), [play(50)])).toEqual(many(50, 50));
    expect(addPlays(many(50, 50), many(200, 50))).toBeNull();
  });
  test("a new start asks only for songs played since", async () => {
    vi.setSystemTime(60 * 60_000);
    api.recentlyPlayed.mockResolvedValueOnce(many(50, 50));
    await new HomeStore().recentlyPlayed();
    expect(api.recentlyPlayed).toHaveBeenLastCalledWith();
    api.recentlyPlayed.mockResolvedValueOnce(many(51, 1));
    const next = new HomeStore();
    expect(await next.recentlyPlayed()).toEqual(many(51, 50));
    expect(api.recentlyPlayed).toHaveBeenLastCalledWith(50 * 60_000);
    expect(next.history).toEqual(many(51, 50));
  });
  test("reads all of it again after a day, or when there may be a gap", async () => {
    vi.setSystemTime(60 * 60_000);
    disk.set("history", { at: 0, value: { full: 0, plays: many(50, 50) } });
    api.recentlyPlayed.mockResolvedValueOnce(many(300, 50)).mockResolvedValueOnce(many(301, 50));
    expect(await new HomeStore().recentlyPlayed()).toEqual(many(301, 50));
    vi.setSystemTime(3 * 86_400_000);
    api.recentlyPlayed.mockReset().mockResolvedValueOnce(many(400, 50));
    await new HomeStore().recentlyPlayed();
    expect(api.recentlyPlayed.mock.calls).toEqual([[]]);
  });
});

describe("hearts", () => {
  const song = (n: number) => `spotify:track:${n}`;
  test("still hold at the next start if Liked Songs didn't change", async () => {
    api.libraryContains.mockResolvedValue([true, false]);
    const a = new LikesStore();
    await a.trust("m1");
    a.ensure([song(1), song(2)]);
    await vi.advanceTimersByTimeAsync(3000);
    const b = new LikesStore();
    await b.trust("m1");
    expect([b.has(song(1)), b.known(song(2)), b.has(song(2))]).toEqual([true, true, false]);
    const c = new LikesStore();
    await c.trust("m2");
    expect(c.known(song(1))).toBe(false);
  });
  test("are not kept once something was liked here or elsewhere", async () => {
    const a = new LikesStore();
    await a.trust("m1");
    a.mark([song(1)], true);
    a.distrust();
    await vi.advanceTimersByTimeAsync(3000);
    expect(disk.size).toBe(0);
    const b = new LikesStore();
    await b.trust("m1");
    await b.trust("m2");
    b.mark([song(1)], true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(disk.size).toBe(0);
  });
});

describe("library", () => {
  const album = (id: string, added_at: string) => ({ added_at, album: { uri: id } });
  const page = (items: unknown[], total = items.length) => ({ items, total, offset: 0, limit: 50, next: null });
  beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
    api.me.mockResolvedValue({ id: "me" });
    api.myPlaylists.mockResolvedValue(page([{ id: "p" }]));
    api.followedArtists.mockResolvedValue({ items: [], next_after: null });
    api.recentlyPlayed.mockResolvedValue([]);
    api.savedTracks.mockResolvedValue(page([], 5));
  });
  afterEach(() => vi.unstubAllGlobals());
  const started = async () => {
    const s = new LibraryStore();
    await s.load();
    await settle();
    return s;
  };

  test("downloads saved albums again only when one was added or removed", async () => {
    const [a, b, c] = [album("a", "1"), album("b", "2"), album("c", "3")];
    api.savedAlbums.mockResolvedValue(page([b, a]));
    expect((await started()).albums).toEqual([b, a]);
    expect(api.savedAlbums.mock.calls).toEqual([[0]]);

    api.savedAlbums.mockReset().mockResolvedValue(page([b], 2));
    expect((await started()).albums).toEqual([b, a]);
    expect(api.savedAlbums.mock.calls).toEqual([[0, 1]]);

    api.savedAlbums.mockReset().mockResolvedValueOnce(page([c], 2)).mockResolvedValueOnce(page([c, b]));
    expect((await started()).albums).toEqual([c, b]);
    expect([likes.known("a"), likes.has("c")]).toEqual([false, true]);
  });
  test("shows the library it knew when there is no connection", async () => {
    api.savedAlbums.mockResolvedValue(page([]));
    await started();
    for (const f of Object.values(api)) f.mockRejectedValue(OFFLINE);
    const s = await started();
    expect(s.playlists).toEqual([{ id: "p" }]);
    expect(s.me).toEqual({ id: "me" });
  });
  test("one look at Liked Songs is enough for a minute, unless something is liked here", async () => {
    api.savedAlbums.mockResolvedValue(page([]));
    const s = await started();
    await s.likedMark();
    expect(api.savedTracks.mock.calls).toEqual([[0, 1]]);
    expect(s.likedTotal).toBe(5);
    s.songLiked(true);
    expect(s.likedTotal).toBe(6);
    await s.likedMark();
    expect(api.savedTracks).toHaveBeenCalledTimes(2);
  });
});

test("coming back to the window reads the library again only after a while", async () => {
  api.myPlaylists.mockResolvedValue({ items: [], total: 0, offset: 0, limit: 50, next: null });
  api.savedTracks.mockResolvedValue({ items: [], total: 0, offset: 0, limit: 1, next: null });
  api.savedAlbums.mockResolvedValue({ items: [], total: 0, offset: 0, limit: 50, next: null });
  api.followedArtists.mockResolvedValue({ items: [], total: 0, next_after: null });
  for (const f of [api.recentlyPlayed, api.topArtists, api.topTracks]) f.mockResolvedValue([]);
  api.me.mockResolvedValue({ id: "me" });
  const lib = new LibraryStore();
  lib.freshen();
  expect(api.myPlaylists).not.toHaveBeenCalled(); // the first load is the app's own
  await lib.load();
  lib.freshen();
  vi.advanceTimersByTime(LIBRARY_FRESH_MS - 1);
  lib.freshen();
  await settle();
  expect(api.myPlaylists).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  lib.freshen();
  await settle();
  expect(api.myPlaylists).toHaveBeenCalledTimes(2);
});
