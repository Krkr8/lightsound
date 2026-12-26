import { describe, expect, it } from "vitest";
import { allowPermission, fromOurPage, startupFailureMessage } from "./security";

const APP = "http://127.0.0.1:5555";

describe("allowPermission", () => {
  it("allows mediaKeySystem", () => {
    expect(allowPermission("mediaKeySystem", "https://sdk.scdn.co", APP)).toBe(true);
    expect(allowPermission("mediaKeySystem", APP, APP)).toBe(true);
  });
  it("allows fullscreen for our own origin only", () => {
    expect(allowPermission("fullscreen", APP, APP)).toBe(true);
    expect(allowPermission("fullscreen", "https://sdk.scdn.co", APP)).toBe(false);
    expect(allowPermission("fullscreen", "http://127.0.0.1:5556", APP)).toBe(false);
  });
  it("allows copying text for our own origin only", () => {
    expect(allowPermission("clipboard-sanitized-write", APP, APP)).toBe(true);
    expect(allowPermission("clipboard-sanitized-write", "https://sdk.scdn.co", APP)).toBe(false);
  });
  it("denies everything else", () => {
    for (const p of ["media", "geolocation", "notifications", "clipboard-read", "midi", "openExternal", "hid", ""]) {
      expect(allowPermission(p, APP, APP), p).toBe(false);
    }
  });
});

describe("fromOurPage", () => {
  it("takes commands from our page, not from a frame in it or another page", () => {
    expect(fromOurPage({ parent: null, origin: APP }, APP)).toBe(true);
    expect(fromOurPage({ parent: {}, origin: APP }, APP)).toBe(false);
    expect(fromOurPage({ parent: {}, origin: "https://sdk.scdn.co" }, APP)).toBe(false);
    expect(fromOurPage({ parent: null, origin: "https://example.com" }, APP)).toBe(false);
    expect(fromOurPage(null, APP)).toBe(false);
    expect(fromOurPage({ parent: null, origin: APP }, null)).toBe(false);
  });
});

describe("startupFailureMessage", () => {
  it("is plain and includes the cause", () => {
    expect(startupFailureMessage(new Error("EADDRINUSE"))).toContain("EADDRINUSE");
    expect(startupFailureMessage("boom")).toContain("boom");
    expect(startupFailureMessage(new Error("x"))).toMatch(/^LightSound could not start/);
  });
});
