import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanDeviceName, DEFAULT_SETTINGS, MAX_DEVICE_NAME, SettingsStore } from "./settings";

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "ls-settings-"));
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe("SettingsStore", () => {
  it("missing file gives defaults", () => {
    const s = new SettingsStore(base);
    expect(s.get()).toEqual(DEFAULT_SETTINGS);
    expect(s.get().bitrate).toBe(320);
    expect(s.settingsPath()).toBe(join(base, "lightsound", "settings.json"));
  });

  it("roundtrip", () => {
    new SettingsStore(base).update({ client_id: "abc", bitrate: 160 });
    const again = new SettingsStore(base).get();
    expect(again).toEqual({ ...DEFAULT_SETTINGS, client_id: "abc", bitrate: 160 });
    expect(readdirSync(join(base, "lightsound"))).toEqual(["settings.json"]);
  });

  it("corrupt file gives defaults", () => {
    mkdirSync(join(base, "lightsound"));
    writeFileSync(join(base, "lightsound", "settings.json"), "{ not json");
    expect(new SettingsStore(base).get()).toEqual(DEFAULT_SETTINGS);
  });

  it("partial file fills defaults", () => {
    mkdirSync(join(base, "lightsound"));
    writeFileSync(join(base, "lightsound", "settings.json"), '{"bitrate":96}');
    const s = new SettingsStore(base).get();
    expect(s.bitrate).toBe(96);
    expect(s.cache_size_mb).toBe(1024);
    expect(s.engine).toBe("browser");
  });

  it("keeps 0.x snake_case keys on disk", () => {
    new SettingsStore(base).update({ device_name: "Desk" });
    const raw = JSON.parse(readFileSync(join(base, "lightsound", "settings.json"), "utf8"));
    expect(raw.device_name).toBe("Desk");
    expect(raw.cache_size_mb).toBe(1024);
    expect(raw.volume).toBe(32767);
  });
});

describe("device names", () => {
  it("cleans names", () => {
    expect(cleanDeviceName("  Desk  ")).toEqual({ ok: true, value: "Desk" });
    expect(cleanDeviceName("   ")).toEqual({ ok: true, value: null });
    expect(cleanDeviceName("a\nb")).toEqual({ ok: false, error: "The device name can't contain line breaks or tabs." });
    expect(cleanDeviceName("a\tb").ok).toBe(false);
    expect(cleanDeviceName("x".repeat(MAX_DEVICE_NAME + 1))).toEqual({
      ok: false,
      error: "Keep the device name to 64 characters or fewer.",
    });
    const e = cleanDeviceName("é".repeat(MAX_DEVICE_NAME));
    expect(e.ok && e.value && [...e.value].length).toBe(MAX_DEVICE_NAME);
  });
});
