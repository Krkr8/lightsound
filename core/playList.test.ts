import { describe, expect, it } from "vitest";
import { around } from "./playList";

const songs = Array.from({ length: 300 }, (_, i) => `spotify:track:${i}`);

describe("around", () => {
  it("leaves a list that fits alone", () => {
    expect(around(songs.slice(0, 100), songs[5], false)).toEqual(songs.slice(0, 100));
    expect(around([], null, true)).toEqual([]);
  });
  it("keeps 19 songs before the chosen one and the ones that follow", () => {
    expect(around(songs, songs[150], false)).toEqual(songs.slice(131, 231));
    expect(around(songs, songs[3], false)).toEqual(songs.slice(0, 100));
    expect(around(songs, null, false)).toEqual(songs.slice(0, 100));
  });
  it("is still full near the end", () => {
    expect(around(songs, songs[299], false)).toEqual(songs.slice(200));
  });
  it("with shuffle on takes the chosen song and others from the whole list", () => {
    const got = around(songs, songs[150], true);
    expect(got).toHaveLength(100);
    expect(got[0]).toBe(songs[150]);
    expect(new Set(got).size).toBe(100);
    expect(got.some((u) => Number(u.split(":")[2]) > 240)).toBe(true);
  });
});
