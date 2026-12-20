import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ trackPlays: vi.fn(async (uris: string[]): Promise<(number | null)[]> => uris.map((u) => (u.endsWith("0") ? null : 1000))) }));
vi.mock("./ipc", () => ({ api }));

import type { Track } from "./ipc";
import { PlaysStore } from "./plays.svelte";

const flush = () => new Promise((r) => setTimeout(r, 0));
const t = (n: number) => `spotify:track:${n}`;

describe("PlaysStore", () => {
  beforeEach(() => vi.clearAllMocks());

  it("asks once per song, batched per tick, and remembers songs without a count", async () => {
    const plays = new PlaysStore();
    plays.ensure([t(1), t(10)]);
    plays.ensure([t(1), t(2), "spotify:local:x"]);
    await flush();
    expect(api.trackPlays.mock.calls).toEqual([[[t(1), t(10), t(2)]]]);
    expect([plays.get(t(1)), plays.get(t(10)), plays.get(null)]).toEqual([1000, null, null]);
    plays.ensure([t(1), t(10)]);
    await flush();
    expect(api.trackPlays).toHaveBeenCalledTimes(1);
    const songs = [1, 10].map((n) => ({ uri: t(n) }) as Track);
    expect(songs.map(plays.column(songs)!)).toEqual(["1,000", ""]);
    expect(plays.column(songs.slice(1))).toBeUndefined();
  });

  it("stays quiet on failure and can ask again", async () => {
    const plays = new PlaysStore();
    api.trackPlays.mockRejectedValueOnce("Playback is not connected yet.");
    plays.ensure([t(1)]);
    await flush();
    expect(plays.get(t(1))).toBeNull();
    plays.ensure([t(1)]);
    await flush();
    expect(plays.get(t(1))).toBe(1000);
  });
});
