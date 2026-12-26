import { describe, expect, it, vi } from "vitest";
import { addedInFront, mix, sampleList, shuffled, stillWaiting } from "./shuffleQueue";
import type { Track } from "./models";

const uri = (i: number) => `spotify:track:${i}`;
const song = (i: number, o: Partial<Track> = {}): Track => ({
  id: String(i), name: `Song ${i}`, uri: uri(i), duration_ms: 1000, explicit: false, artists: [], album: null, is_playable: true, is_local: false, ...o,
});
const range = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => a + i);
const sorted = (l: string[]) => [...l].sort();

describe("shuffled", () => {
  it("keeps every song once", () => {
    const list = range(0, 30).map(uri);
    expect(sorted(shuffled(list))).toEqual(sorted(list));
  });
  it("never hands back the order it was given", () => {
    for (let i = 0; i < 50; i++) expect(shuffled(["a", "b"])).toEqual(["b", "a"]);
  });
  it("leaves one song alone", () => expect(shuffled(["a"])).toEqual(["a"]));
});

describe("mix", () => {
  it("starts with the song that is playing and shuffles the rest", () => {
    const out = mix(uri(0), range(1, 10).map((i) => song(i)), []);
    expect(out[0]).toBe(uri(0));
    expect(sorted(out)).toEqual(sorted(range(0, 10).map(uri)));
    expect(out).not.toEqual(range(0, 10).map(uri));
  });
  it("leaves out repeats, the playing song, local files and songs that can't be played; keeps episodes", () => {
    const queued = [song(0), song(1), song(1), song(2), song(3, { is_local: true, uri: "spotify:local:x" }), song(4, { is_playable: false }), song(5, { uri: "spotify:episode:5" })];
    expect(sorted(mix(uri(0), queued, []))).toEqual(["spotify:episode:5", uri(0), uri(1), uri(2)]);
  });
  it("tops up from the list to 100 songs without dropping a queued one", () => {
    const out = mix(uri(0), range(1, 21).map((i) => song(i)), range(0, 400).map(uri));
    expect(out).toHaveLength(100);
    expect(new Set(out).size).toBe(100);
    for (const i of range(1, 21)) expect(out).toContain(uri(i));
  });
});

describe("songs added by hand", () => {
  it("counts only the ones in front", () => {
    expect(addedInFront([song(7), song(8), song(1), song(9)], [uri(7), uri(8), uri(9)])).toBe(2);
    expect(addedInFront([song(7), song(7)], [uri(7)])).toBe(1);
    expect(addedInFront([song(1)], [])).toBe(0);
  });
  it("forgets a song, and any skipped before it, once it plays", () => {
    expect(stillWaiting([uri(7), uri(8), uri(9)], uri(8))).toEqual([uri(9)]);
    expect(stillWaiting([uri(7)], uri(1))).toEqual([uri(7)]);
    expect(stillWaiting(undefined, null)).toEqual([]);
  });
});

describe("sampleList", () => {
  const page = (all: Track[], size: number) => vi.fn(async (offset: number) => ({
    items: all.slice(offset, offset + size), total: all.length, offset, limit: size, next: offset + size < all.length ? "more" : null,
  }));
  it("reads one page of a short list", async () => {
    const load = page(range(0, 30).map((i) => song(i)), 50);
    expect(await sampleList(load)).toHaveLength(30);
    expect(load).toHaveBeenCalledTimes(1);
  });
  it("reads two pages at most, the second a random one that exists", async () => {
    for (const r of [0, 0.5, 0.999]) {
      const load = page(range(0, 474).map((i) => song(i)), 50);
      const got = await sampleList(load, () => r);
      expect(load).toHaveBeenCalledTimes(2);
      expect(got).toHaveLength(100); // also when the second one is the short last page
    }
  });
});
