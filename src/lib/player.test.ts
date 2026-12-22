import { expect, test } from "vitest";
import { positionAt, emptyState, player } from "./player.svelte";

const base = { ...emptyState(), positionMs: 10_000, durationMs: 20_000, updatedAtMs: 1_000 };

test("interpolates while playing", () => {
  expect(positionAt({ ...base, playing: true }, 3_000)).toBe(12_000);
});

test("clamps at duration", () => {
  expect(positionAt({ ...base, playing: true }, 100_000)).toBe(20_000);
});

test("frozen when paused", () => {
  expect(positionAt({ ...base, playing: false }, 50_000)).toBe(10_000);
});

test("a clock from before the state doesn't move the position back", () => {
  expect(positionAt({ ...base, playing: true, updatedAtMs: 60_000 }, 1_000)).toBe(10_000);
});

test("the song on screen changes only when shown", () => {
  player.state = { ...base, trackUri: "spotify:track:a", artists: [{ name: "A", uri: "spotify:artist:x" }] };
  player.show();
  const first = player.shown;
  expect(first).toEqual({ trackUri: "spotify:track:a", artistId: "x" });
  player.state = { ...player.state, positionMs: 5_000 };
  player.show();
  expect(player.shown).toBe(first); // same song: nothing depending on it runs again
  player.state = { ...player.state, trackUri: "spotify:track:b" };
  expect(player.shown).toBe(first);
  player.show();
  expect(player.shown.trackUri).toBe("spotify:track:b");
});
