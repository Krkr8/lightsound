import { describe, expect, it } from "vitest";
import { routeForUri } from "./router.svelte";
import { formatAddedAt } from "./format";

describe("Milestone 2 helpers", () => {
  it("maps supported Spotify URIs", () => {
    expect(routeForUri("spotify:album:a")).toEqual({ name: "album", id: "a" });
    expect(routeForUri("spotify:artist:b")).toEqual({ name: "artist", id: "b" });
    expect(routeForUri("spotify:playlist:c")).toEqual({ name: "playlist", id: "c" });
    expect(routeForUri("spotify:track:d")).toBeNull();
  });
  it("formats added dates", () => {
    expect(formatAddedAt("2026-11-15T12:00:00Z", new Date("2026-11-18T12:00:00Z"))).toBe("3 days ago");
    expect(formatAddedAt("2026-10-01T12:00:00Z", new Date("2026-11-18T12:00:00Z"))).toBe("Oct 1, 2026");
  });
  it("uses Spotify's relative wording for recent dates", () => {
    const now = new Date("2026-11-18T12:00:00Z");
    expect(formatAddedAt("2026-11-18T11:59:30Z", now)).toBe("1 minute ago");
    expect(formatAddedAt("2026-11-18T05:00:00Z", now)).toBe("7 hours ago");
    expect(formatAddedAt("2026-11-17T12:00:00Z", now)).toBe("1 day ago");
    expect(formatAddedAt("2026-11-10T12:00:00Z", now)).toBe("1 week ago");
    expect(formatAddedAt("2026-10-27T12:00:00Z", now)).toBe("3 weeks ago");
  });
});
