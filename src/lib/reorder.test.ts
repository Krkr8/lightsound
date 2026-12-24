import { expect, test } from "vitest";
import { dropIndex, edgeScroll, moveItem, rowKeys, stepAside } from "./reorder";

test("a row lands on the slot it covers most, inside the list", () => {
  expect(dropIndex(2, 31, 64, 10)).toBe(2);
  expect(dropIndex(2, 33, 64, 10)).toBe(3);
  expect(dropIndex(2, -130, 64, 10)).toBe(0);
  expect(dropIndex(2, 9999, 64, 10)).toBe(9);
});

test("the rows in between step aside to where the drop will put them", () => {
  const list = ["a", "b", "c", "d", "e"];
  for (const [from, to] of [[1, 3], [3, 1], [0, 4], [4, 0], [2, 2]]) {
    const seen: string[] = [];
    list.forEach((x, i) => { seen[i === from ? to : i + stepAside(i, from, to)] = x; });
    expect(seen).toEqual(moveItem(list, from, to));
  }
});

test("a song keeps its key when others move, also when it is there twice", () => {
  const uris = ["a", "b", "a", "c"];
  expect(rowKeys(uris)).toEqual(["a", "b", "a#1", "c"]);
  expect(new Set(rowKeys(moveItem(uris, 3, 0)))).toEqual(new Set(rowKeys(uris)));
});

test("scrolls near the edges only, and never faster than the limit", () => {
  expect(edgeScroll(300, 0, 600)).toBe(0);
  expect(edgeScroll(47, 0, 600)).toBe(-1);
  expect(edgeScroll(-500, 0, 600)).toBe(-14);
  expect(edgeScroll(599, 0, 600)).toBeGreaterThan(10);
});
