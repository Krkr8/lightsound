import { describe, expect, it } from "vitest";
import { layoutWidths, clampPanelWidth } from "./layout";

// Measured on Spotify 1.2.95 (window width → library / main / right panel).
describe("layoutWidths", () => {
  it("keeps preferred widths when they fit (1536)", () => {
    expect(layoutWidths(1536, 280, 420, true)).toEqual({ lib: 280, main: 804, right: 420, libCollapsed: false });
  });
  it("collapses the library to the icon rail when main would drop below its minimum (1000)", () => {
    expect(layoutWidths(1000, 280, 420, true)).toEqual({ lib: 72, main: 476, right: 420, libCollapsed: true });
  });
  it("shrinks both panels evenly before collapsing (1050, panels 310)", () => {
    expect(layoutWidths(1050, 310, 310, true)).toEqual({ lib: 301, main: 416, right: 301, libCollapsed: false });
  });
  it("shrinks the right panel to its minimum once the library is a rail (800)", () => {
    expect(layoutWidths(800, 310, 310, true)).toEqual({ lib: 72, main: 416, right: 280, libCollapsed: true });
  });
  it("gives the right panel's space to main when it is closed", () => {
    expect(layoutWidths(1536, 280, 420, false)).toEqual({ lib: 280, main: 1232, right: 0, libCollapsed: false });
  });
  it("keeps a user-collapsed library collapsed", () => {
    expect(layoutWidths(1536, 72, 420, true)).toEqual({ lib: 72, main: 1012, right: 420, libCollapsed: true });
  });
});

describe("clampPanelWidth", () => {
  it("clamps between min and max", () => {
    expect(clampPanelWidth(500, 280, 420, 200)).toBe(420);
    expect(clampPanelWidth(300, 280, 420, 200)).toBe(300);
    expect(clampPanelWidth(250, 280, 420, 200)).toBe(280);
  });
  it("snaps to collapsed below the collapse point", () => {
    expect(clampPanelWidth(150, 280, 420, 200, 72)).toBe(72);
  });
});

import { headerTitleSize, trackColumns, entityHeader } from "./layout";
describe("headerTitleSize", () => {
  it("uses the largest encore size that fits on one line", () => {
    expect(headerTitleSize(500, 562, 804, "entity")).toBe(96);
    expect(headerTitleSize(800, 562, 804, "entity")).toBe(64);
    expect(headerTitleSize(1500, 562, 804, "entity")).toBe(32);
  });
  it("caps playlists at 32 px and artists at 48 px when main is under 600 px", () => {
    expect(headerTitleSize(300, 300, 476, "entity")).toBe(32);
    expect(headerTitleSize(220, 296, 476, "artist")).toBe(48);
  });
});

describe("entityHeader", () => {
  it("matches Spotify's fluid header at 804 px main and 794 px window", () => {
    const h = entityHeader(804, 794);
    expect(h.image).toBeCloseTo(178, 0);
    expect(h.spacing).toBeCloseTo(19.8491, 4);
    expect(h.height).toBeCloseTo(238.2, 1);
  });
  it("bottoms out at 128 px image, 16 px spacing, 186 px height under 600 px", () => {
    expect(entityHeader(476, 794)).toEqual({ image: 128, spacing: 16, height: 186 });
  });
});

describe("trackColumns", () => {
  it("shows album and date columns on a wide table", () => {
    expect(trackColumns(762, { album: true, added: true })).toEqual({
      template: "16px minmax(0, 4fr) minmax(0, 2fr) minmax(0, 2fr) minmax(120px, 1fr)", album: true, added: true,
    });
  });
  it("drops album and date when the table is narrow", () => {
    expect(trackColumns(442, { album: true, added: true })).toEqual({
      template: "16px minmax(0, 4fr) minmax(120px, 1fr)", album: false, added: false,
    });
  });
  it("album pages: number, title, duration", () => {
    expect(trackColumns(762, { album: false, added: false }).template).toBe("16px minmax(0, 4fr) minmax(120px, 1fr)");
  });
});
