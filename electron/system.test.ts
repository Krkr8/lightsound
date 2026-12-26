import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Autostart } from "./autostart";
import { configDir, moveOldProfile } from "./configDir";
import { openAt } from "./windowPlace";

let base: string;
beforeEach(() => { base = mkdtempSync(join(tmpdir(), "ls-system-")); });
afterEach(() => { rmSync(base, { recursive: true, force: true }); });

describe("config folder", () => {
  it("follows XDG_CONFIG_HOME", () => {
    expect(configDir({ XDG_CONFIG_HOME: "/x" }, "/home/a")).toBe("/x/lightsound");
    expect(configDir({}, "/home/a")).toBe("/home/a/.config/lightsound");
  });
  it("moves an old profile once and overwrites nothing", () => {
    const from = join(base, "old");
    const to = join(base, "new");
    mkdirSync(join(from, "IndexedDB"), { recursive: true });
    writeFileSync(join(from, "IndexedDB", "x"), "songs");
    writeFileSync(join(from, "tokens.bin"), "old sign-in");
    writeFileSync(join(from, "settings.json"), "old");
    writeFileSync(join(from, "SingletonLock"), "");
    mkdirSync(to);
    writeFileSync(join(to, "settings.json"), "new");
    expect(moveOldProfile(to, from)).toBe(true);
    expect(readdirSync(to).sort()).toEqual(["IndexedDB", "settings.json", "tokens.bin"]);
    expect(readFileSync(join(to, "settings.json"), "utf8")).toBe("new");
    expect(moveOldProfile(to, from)).toBe(false);
  });
  it("leaves a folder without a sign-in, and the usual folder, alone", () => {
    expect(moveOldProfile(base, base)).toBe(false);
    mkdirSync(join(base, "old"));
    expect(moveOldProfile(join(base, "new"), join(base, "old"))).toBe(false);
    expect(readdirSync(base)).toEqual(["old"]);
  });
});

describe("start with the computer", () => {
  it("writes and removes the desktop entry", () => {
    const a = new Autostart(base);
    const file = join(base, "autostart", "lightsound.desktop");
    expect(a.on()).toBe(false);
    a.set(false);
    a.set(true);
    expect(a.on()).toBe(true);
    expect(readFileSync(file, "utf8")).toContain("Exec=lightsound --hidden\n");
    writeFileSync(file, readFileSync(file, "utf8").replace("enabled=true", "enabled=false"));
    expect(a.on()).toBe(false);
    a.set(true);
    expect(a.on()).toBe(true);
    a.set(false);
    expect(a.on()).toBe(false);
  });
});

describe("window place", () => {
  const screen = { x: 0, y: 0, width: 1920, height: 1040 };
  const second = { x: 1920, y: 0, width: 1280, height: 700 };
  const at = (o: object = {}) => ({ x: 100, y: 50, width: 1400, height: 900, maximized: false, ...o });
  it("opens where it was", () => {
    expect(openAt(null, [screen])).toEqual({ width: 1280, height: 800 });
    expect(openAt(at(), [second, screen])).toEqual({ x: 100, y: 50, width: 1400, height: 900 });
  });
  it("fits the screen that is there now", () => {
    expect(openAt(at({ x: 2000 }), [screen])).toEqual({ width: 1400, height: 900 });
    expect(openAt(at({ x: 2000 }), [screen, second])).toEqual({ x: 2000, y: 50, width: 1280, height: 700 });
    expect(openAt(at({ x: 1880 }), [screen])).toEqual({ width: 1400, height: 900 }); // 40 px left on screen
    expect(openAt(at({ width: 10, height: 10 }), [])).toEqual({ width: 900, height: 600 });
  });
});
