import { describe, expect, it } from "vitest";
import { thumbGeometry } from "./scrollbar";

describe("thumbGeometry", () => {
  it("is null when nothing scrolls", () => {
    expect(thumbGeometry(0, 600, 600)).toBeNull();
  });
  it("sizes the thumb by the visible share and places it by scroll position", () => {
    expect(thumbGeometry(0, 1200, 600)).toEqual({ top: 0, height: 300 });
    expect(thumbGeometry(600, 1200, 600)).toEqual({ top: 300, height: 300 });
  });
  it("never shrinks the thumb below 24 px", () => {
    expect(thumbGeometry(0, 100000, 600)!.height).toBe(24);
    expect(thumbGeometry(99400, 100000, 600)!.top).toBe(576);
  });
});
