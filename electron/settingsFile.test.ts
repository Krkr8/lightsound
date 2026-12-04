import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, SettingsStore } from "../core/settings";
import { defaultConfigBase, fileSettingsIo, settingsFilePath } from "./settingsFile";

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "ls-settings-"));
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe("settings file", () => {
  it("lives in <base>/lightsound/settings.json", () => {
    expect(settingsFilePath(base)).toBe(join(base, "lightsound", "settings.json"));
  });

  it("uses XDG_CONFIG_HOME when set", () => {
    vi.stubEnv("XDG_CONFIG_HOME", "/x/config");
    expect(defaultConfigBase()).toBe("/x/config");
  });

  it("missing file reads as null", () => {
    expect(fileSettingsIo(settingsFilePath(base)).read()).toBeNull();
  });

  it("roundtrip leaves only settings.json behind", () => {
    const io = fileSettingsIo(settingsFilePath(base));
    new SettingsStore(io).update({ client_id: "abc", bitrate: 160 });
    expect(new SettingsStore(fileSettingsIo(settingsFilePath(base))).get()).toEqual({
      ...DEFAULT_SETTINGS,
      client_id: "abc",
      bitrate: 160,
    });
    expect(readdirSync(join(base, "lightsound"))).toEqual(["settings.json"]);
  });
});
