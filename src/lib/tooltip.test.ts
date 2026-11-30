import { describe, expect, it } from "vitest";
import { tipPosition } from "./tooltip";

const rect = (x: number, y: number, w: number, h: number) => ({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h });
const vp = { width: 1536, height: 794 };

describe("tipPosition", () => {
  it("centres the tip 8 px above the element", () => {
    expect(tipPosition(rect(100, 300, 32, 32), 60, 28, vp)).toEqual({ left: 86, top: 264, placement: "top" });
  });
  it("goes below when there is no room above", () => {
    expect(tipPosition(rect(100, 10, 32, 32), 60, 28, vp)).toEqual({ left: 86, top: 50, placement: "bottom" });
  });
  it("stays 8 px inside the window edges", () => {
    expect(tipPosition(rect(0, 300, 20, 20), 100, 28, vp).left).toBe(8);
    expect(tipPosition(rect(1520, 300, 16, 16), 100, 28, vp).left).toBe(1428);
  });
});
