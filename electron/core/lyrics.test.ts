import { describe, expect, it } from "vitest";
import { BASE_URL, LyricsClient, bestMatch, durationS, intoLyrics, requestUrl, searchUrl, userAgent } from "./lyrics";

type Reply = { status: number; body: unknown };
function fakeFetch(replies: Reply[]) {
  const seen: { url: string; headers: Record<string, string> }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    seen.push({ url, headers: init?.headers as Record<string, string> });
    const r = replies.shift();
    if (!r) throw new Error("no more replies");
    return new Response(JSON.stringify(r.body), { status: r.status });
  }) as unknown as typeof fetch;
  return { f, seen };
}
const client = (replies: Reply[]) => {
  const x = fakeFetch(replies);
  return { c: new LyricsClient({ base: "http://x.test/", version: "1.2.3", fetch: x.f }), ...x };
};

describe("lyrics urls", () => {
  it("encodes and rounds duration", () => {
    expect(requestUrl(BASE_URL, "AC/DC", "Back in Black", "Back in Black", durationS(213_456))).toBe(
      "https://lrclib.net/api/get?artist_name=AC%2FDC&track_name=Back+in+Black&album_name=Back+in+Black&duration=213",
    );
    expect(durationS(213_500)).toBe(214);
    expect(searchUrl(BASE_URL, "A", "B C")).toBe("https://lrclib.net/api/search?artist_name=A&track_name=B+C");
  });
  it("user agent carries the version", () => {
    expect(userAgent("1.0.0")).toBe("LightSound/1.0.0 (https://github.com/Krkr8/lightsound)");
  });
});

describe("records", () => {
  it("empty record is no lyrics", () => {
    expect(intoLyrics({ duration: 200, instrumental: false, plainLyrics: "  ", syncedLyrics: null })).toBeNull();
  });
  it("instrumental counts", () => {
    expect(intoLyrics({ instrumental: true })).toEqual({ synced: null, plain: null, instrumental: true });
  });
  it("best match takes closest duration within 3s", () => {
    const l = bestMatch(
      [
        { duration: 190, plainLyrics: "far" },
        { duration: 201, plainLyrics: "near" },
        { duration: 199.5, syncedLyrics: "[00:01.00]x" },
      ],
      200,
    );
    expect(l?.synced).toBe("[00:01.00]x");
    expect(bestMatch([{ duration: 150, plainLyrics: "x" }], 200)).toBeNull();
    expect(bestMatch([{ plainLyrics: "no duration" }], 200)).toBeNull();
  });
});

describe("LyricsClient", () => {
  it("exact hit needs no search", async () => {
    const { c, seen } = client([{ status: 200, body: { duration: 200, syncedLyrics: "[00:01.00]a" } }]);
    expect((await c.get("u", "A", "B", "C", 200_000))?.synced).toBe("[00:01.00]a");
    expect(seen).toHaveLength(1);
  });
  it("falls back to search, sends user agent, then caches", async () => {
    const { c, seen } = client([
      { status: 404, body: { code: 404 } },
      { status: 200, body: [{ duration: 200, plainLyrics: "hello" }] },
    ]);
    expect((await c.get("spotify:track:1", "A", "B", "C", 200_000))?.plain).toBe("hello");
    expect(seen[0].url.startsWith("http://x.test/api/get?")).toBe(true);
    expect(seen[0].headers["User-Agent"]).toBe("LightSound/1.2.3 (https://github.com/Krkr8/lightsound)");
    expect(seen[1].url.startsWith("http://x.test/api/search?")).toBe(true);
    expect((await c.get("spotify:track:1", "A", "B", "C", 200_000))?.plain).toBe("hello");
    expect(seen).toHaveLength(2);
  });
  it("caches 'no lyrics'", async () => {
    const { c, seen } = client([
      { status: 404, body: {} },
      { status: 200, body: [] },
    ]);
    expect(await c.get("u", "A", "B", "C", 1000)).toBeNull();
    expect(await c.get("u", "A", "B", "C", 1000)).toBeNull();
    expect(seen).toHaveLength(2);
  });
  it("server error is an error and not cached", async () => {
    const { c } = client([
      { status: 500, body: {} },
      { status: 200, body: { duration: 1, syncedLyrics: "[00:00.50]a" } },
    ]);
    await expect(c.get("u", "A", "B", "C", 1000)).rejects.toThrow("lyrics service answered 500");
    expect(await c.get("u", "A", "B", "C", 1000)).not.toBeNull();
  });
  it("search failure is an error and not cached", async () => {
    const { c } = client([
      { status: 404, body: {} },
      { status: 503, body: {} },
      { status: 200, body: { syncedLyrics: "x" } },
    ]);
    await expect(c.get("u", "A", "B", "C", 1000)).rejects.toThrow("lyrics service answered 503");
    expect(await c.get("u", "A", "B", "C", 1000)).not.toBeNull();
  });
  it("network failure rejects", async () => {
    const { c } = client([]);
    await expect(c.get("u", "A", "B", "C", 1000)).rejects.toThrow();
  });
  it("cache restarts at 500 entries", async () => {
    const replies: Reply[] = Array.from({ length: 502 }, () => ({ status: 200, body: { plainLyrics: "x" } }));
    const { c, seen } = client(replies);
    for (let i = 0; i < 500; i++) await c.get(`u${i}`, "A", "B", "C", 1000);
    await c.get("u0", "A", "B", "C", 1000);
    expect(seen).toHaveLength(500); // still cached
    await c.get("u500", "A", "B", "C", 1000); // clears, then stores u500
    await c.get("u0", "A", "B", "C", 1000); // refetched
    expect(seen).toHaveLength(502);
  });
});
