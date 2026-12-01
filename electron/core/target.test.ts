import { describe, expect, it } from "vitest";
import { chooseTarget, isOwnDevice, validateClientId } from "./target";

describe("isOwnDevice", () => {
  it("matches new and old names", () => {
    expect(isOwnDevice("LightSound", null)).toBe(true);
    expect(isOwnDevice("LightSound on my-laptop", null)).toBe(true);
    expect(isOwnDevice("my-laptop", null)).toBe(false);
    expect(isOwnDevice("LightSounds", null)).toBe(false);
  });
  it("with a custom name matches only that name", () => {
    expect(isOwnDevice("Desk", "Desk")).toBe(true);
    expect(isOwnDevice("LightSound", "Desk")).toBe(false);
    expect(isOwnDevice("Desk speaker", "Desk")).toBe(false);
  });
});

describe("chooseTarget", () => {
  it("another active device gets the commands", () => {
    expect(chooseTarget(true, "me")).toEqual({ kind: "active" });
    expect(chooseTarget(true, null)).toEqual({ kind: "active" });
  });
  it("this computer otherwise", () => {
    expect(chooseTarget(false, "me")).toEqual({ kind: "local", deviceId: "me" });
  });
  it("player still starting and nothing elsewhere", () => {
    expect(chooseTarget(false, null)).toEqual({ kind: "not-ready" });
  });
});

describe("validateClientId", () => {
  it("is trimmed and accepted", () => {
    expect(validateClientId("  0123456789abcdef0123456789ABCDEF \n")).toEqual({ ok: true, value: "0123456789abcdef0123456789ABCDEF" });
  });
  it("rejects wrong length or characters", () => {
    for (const bad of ["abc", "0123456789abcdef0123456789abcdeg", ""]) expect(validateClientId(bad).ok).toBe(false);
  });
});
