import { expect, it } from "vitest";
import { gapAt, landsAt } from "./rowDrag.svelte";

it("a row lands in the gap nearest to the pointer", () => {
  expect([-20, 10, 29, 57, 500].map((y) => gapAt(y, 56, 4))).toEqual([0, 0, 1, 1, 4]);
  // Row 1 dropped above row 0, beside itself (twice), below row 2, and at the end.
  expect([0, 1, 2, 3, 4].map((gap) => landsAt(1, gap))).toEqual([0, 1, 1, 2, 3]);
});
