import { describe, expect, it } from "vitest";
import { dominantColor, headerColors, lyricsPalette, toOklch, type Rgb } from "./coverColor";

function pixels(list: [Rgb, number][]): Uint8ClampedArray {
  const out: number[] = [];
  for (const [[r, g, b], n] of list) for (let i = 0; i < n; i++) out.push(r, g, b, 255);
  return new Uint8ClampedArray(out);
}

describe("dominantColor", () => {
  it("picks_majority_hue_ignoring_near_black_and_near_white", () => {
    const c = dominantColor(pixels([[[0, 0, 0], 500], [[255, 255, 255], 500], [[200, 30, 40], 60], [[30, 60, 200], 40]]))!;
    expect(c[0]).toBeGreaterThan(150);
    expect(c[2]).toBeLessThan(80);
  });
  it("all_grey_image_returns_grey", () => {
    const [r, g, b] = dominantColor(pixels([[[120, 120, 120], 50], [[90, 90, 90], 50]]))!;
    expect(r).toBe(g);
    expect(g).toBe(b);
  });
  it("empty_returns_null", () => {
    expect(dominantColor(new Uint8ClampedArray())).toBeNull();
    expect(dominantColor(new Uint8ClampedArray([10, 200, 10, 0]))).toBeNull(); // fully transparent
  });
});

describe("palettes", () => {
  it("default grey matches the reference's grey header", () => {
    expect(headerColors(null)).toEqual({ bright: "rgb(83, 83, 83)", dark: "rgb(53, 53, 53)" });
  });
  it("dark colour keeps the hue at the reference lightness", () => {
    // Reference pair: rgb(202, 141, 0) over rgb(81, 42, 0) (OKLCH L ≈ 0.33).
    const dark = headerColors([202, 141, 0]).dark;
    const [r, g, b] = dark.match(/\d+/g)!.map(Number) as Rgb;
    expect(toOklch([r, g, b])[0]).toBeCloseTo(0.325, 2);
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
  });
  it("lyrics: white lines on the dark colour, upcoming lines a clearly darker tint", () => {
    const p = lyricsPalette([136, 32, 48]);
    expect(p.active).toBe("rgb(255, 255, 255)");
    const tint = p.inactive.match(/\d+/g)!.map(Number) as Rgb;
    expect(toOklch(tint)[0]).toBeCloseTo(0.62, 2);
    expect(tint[0]).toBeGreaterThan(tint[1]);
    // Still readable on the background, but well apart from the white current line.
    const bg = p.background.match(/\d+/g)!.map(Number) as Rgb;
    expect(toOklch(tint)[0] - toOklch(bg)[0]).toBeGreaterThan(0.25);
    expect(1 - toOklch(tint)[0]).toBeGreaterThan(0.3);
  });
});
