import { expect, test } from "vitest";
import { positionAt, emptyState } from "./player.svelte";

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
