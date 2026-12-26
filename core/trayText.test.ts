import { expect, it } from "vitest";
import { traySong } from "./trayText";

it("shows the song and its artists, cut when long", () => {
  const artists = [{ name: "B", uri: "" }, { name: "C", uri: "" }];
  expect(traySong({ title: "A", artists })).toBe("A · B, C");
  expect(traySong({ title: "A", artists: [] })).toBe("A");
  expect(traySong({ title: null, artists: [] })).toBeNull();
  expect(traySong(null)).toBeNull();
  const long = traySong({ title: "🎵".repeat(80), artists })!;
  expect([...long]).toHaveLength(60);
  expect(long.endsWith("🎵…")).toBe(true);
});
