import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, SettingsStore } from "../core/settings";
import { fileLastStore, fileSettingsIo, settingsFilePath } from "./settingsFile";

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "ls-settings-"));
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

describe("settings file", () => {
  it("missing file reads as null", () => {
    expect(fileSettingsIo(settingsFilePath(base)).read()).toBeNull();
  });

  it("roundtrip leaves only settings.json behind", () => {
    const io = fileSettingsIo(settingsFilePath(base));
    new SettingsStore(io).update({ client_id: "abc", close_to_tray: true });
    expect(new SettingsStore(fileSettingsIo(settingsFilePath(base))).get()).toEqual({
      ...DEFAULT_SETTINGS,
      client_id: "abc",
      close_to_tray: true,
    });
    expect(readdirSync(base)).toEqual(["settings.json"]);
  });

  it("the last song has its own file, gone after a log-out", () => {
    const store = fileLastStore(join(base, "new", "last-song.json"));
    expect(store.load()).toBeNull();
    store.save("{}");
    expect(store.load()).toBe("{}");
    store.save(null);
    store.save(null);
    expect(store.load()).toBeNull();
  });
});
