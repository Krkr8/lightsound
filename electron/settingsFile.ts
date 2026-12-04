import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { SettingsIo } from "../core/settings";

/** Default base: `$XDG_CONFIG_HOME` or `~/.config`. */
export function defaultConfigBase(): string {
  return process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
}

/** `<base>/lightsound/settings.json`, the file 0.x used too. */
export function settingsFilePath(base: string = defaultConfigBase()): string {
  return join(base, "lightsound", "settings.json");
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
    write(text) {
      mkdirSync(dirname(path), { recursive: true });
      const tmp = `${path}.tmp`;
      writeFileSync(tmp, text);
      renameSync(tmp, path);
    },
  };
}
