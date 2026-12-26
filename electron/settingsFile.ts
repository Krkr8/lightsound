import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { configDir } from "./configDir";
import type { LastStore } from "../core/lastSong";
import type { SettingsIo } from "../core/settings";

/** The file 0.x used too. */
export function settingsFilePath(dir: string = configDir()): string {
  return join(dir, "settings.json");
}

/** Reads the file (null when missing) and writes it atomically: temp file, then rename. */
export function fileSettingsIo(path: string): SettingsIo {
  return {
    read() {
      try {
        return readFileSync(path, "utf8");
      } catch {
        return null;
      }
    },
    write: (text) => writeWhole(path, text),
  };
}

/** The last song, next to the settings. */
export const fileLastStore = (path: string): LastStore => ({
  load: () => fileSettingsIo(path).read(),
  save: (text) => (text === null ? rmSync(path, { force: true }) : writeWhole(path, text)),
});

function writeWhole(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}
