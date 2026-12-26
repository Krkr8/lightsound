import { expect, it } from "vitest";
import { NONE, select, selectAll } from "./selection";

const rows = (s: { picked: ReadonlySet<number> }) => [...s.picked].sort((a, b) => a - b);

it("a click picks one row", () => {
  expect(rows(select(select(NONE, 2), 5))).toEqual([5]);
});
it("Ctrl adds and takes away", () => {
  const two = select(select(NONE, 2), 5, { ctrl: true });
  expect(rows(two)).toEqual([2, 5]);
  expect(rows(select(two, 2, { ctrl: true }))).toEqual([5]);
});
it("Shift picks the range from the last click, in both directions", () => {
  const at = select(NONE, 4);
  const down = select(at, 6, { shift: true });
  expect(rows(down)).toEqual([4, 5, 6]);
  expect(rows(select(down, 2, { shift: true }))).toEqual([2, 3, 4]);
  expect(rows(select(select(at, 9, { ctrl: true }), 7, { shift: true, ctrl: true }))).toEqual([4, 7, 8, 9]);
});
it("Shift without a click before it picks the row", () => {
  expect(rows(select(NONE, 3, { shift: true }))).toEqual([3]);
});
it("everything, or nothing in an empty list", () => {
  expect(rows(selectAll(3))).toEqual([0, 1, 2]);
  expect(selectAll(0)).toBe(NONE);
});
