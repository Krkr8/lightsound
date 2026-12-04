import { describe, expect, it } from "vitest";
import { visibleRange } from "./virtualRows";

const base = { scrollTop: 0, viewportHeight: 560, tableTop: 0, rowHeight: 56, count: 1000, overscan: 0 };

describe("visibleRange", () => {
  it("is empty for an empty list", () => {
    expect(visibleRange({ ...base, count: 0 })).toEqual({ start: 0, end: 0, padTop: 0, padBottom: 0 });
  });

  it("shows the first screen at the top", () => {
    expect(visibleRange(base)).toEqual({ start: 0, end: 10, padTop: 0, padBottom: 990 * 56 });
  });

  it("shows the last screen at the bottom", () => {
    const r = visibleRange({ ...base, scrollTop: 1000 * 56 - 560 });
    expect(r).toEqual({ start: 990, end: 1000, padTop: 990 * 56, padBottom: 0 });
  });

  it("covers partly visible rows when scrolled part way into a table below a header", () => {
    // The table starts 300 px down the page; 100 px of it is scrolled out of view.
    const r = visibleRange({ ...base, tableTop: 300, scrollTop: 400 });
    expect(r.start).toBe(1); // row 1 spans 56..112, so it is partly on screen
    expect(r.end).toBe(12); // the viewport ends at 660 px into the table, inside row 11
    expect(r.padTop).toBe(56);
    expect(r.padBottom).toBe((1000 - 12) * 56);
  });

  it("shows only the rows below the header while the table starts lower on screen", () => {
    const r = visibleRange({ ...base, tableTop: 400, scrollTop: 0 });
    expect(r).toEqual({ start: 0, end: 3, padTop: 0, padBottom: 997 * 56 });
  });

  it("renders every row when the viewport is taller than the list", () => {
    expect(visibleRange({ ...base, count: 5, viewportHeight: 2000 })).toEqual({ start: 0, end: 5, padTop: 0, padBottom: 0 });
  });

  it("adds overscan on both sides and clamps it to the list", () => {
    expect(visibleRange({ ...base, scrollTop: 56 * 100, overscan: 8 })).toMatchObject({ start: 92, end: 118 });
    expect(visibleRange({ ...base, overscan: 8 })).toMatchObject({ start: 0, end: 18 });
    expect(visibleRange({ ...base, scrollTop: 1000 * 56 - 560, overscan: 8 })).toMatchObject({ start: 982, end: 1000, padBottom: 0 });
  });

  it("renders nothing past the end when the list is scrolled out of view above", () => {
    const r = visibleRange({ ...base, count: 10, scrollTop: 5000 });
    expect(r).toEqual({ start: 10, end: 10, padTop: 560, padBottom: 0 });
  });

  it("renders everything when the row height isn't known yet", () => {
    expect(visibleRange({ ...base, rowHeight: 0, count: 7 })).toEqual({ start: 0, end: 7, padTop: 0, padBottom: 0 });
  });
});
