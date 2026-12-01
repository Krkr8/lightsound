import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/** Keys are the 0.x JSON keys (snake_case) so 0.x and 1.0 read the same file. */
export interface Settings {
  /** The user's own Spotify Web API Client ID. */
  client_id: string | null;
  /** Streaming bitrate in kbps: 96, 160 or 320. */
  bitrate: number;
  normalisation: boolean;
  cache_size_mb: number;
  close_to_tray: boolean;
  /** 0..=65535. */
  volume: number;
  engine: string;
  /** Name shown in Spotify Connect; null uses the default. */
  device_name: string | null;
  /** Set once the 0.x sign-in has been migrated (1.0 only). */
  migrated_from_legacy: boolean;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  client_id: null,
  bitrate: 320,
  normalisation: false,
  cache_size_mb: 1024,
  close_to_tray: false,
  volume: 65535 >> 1,
  engine: "browser",
  device_name: null,
  migrated_from_legacy: false,
});

export const MAX_DEVICE_NAME = 64;

export type CleanName = { ok: true; value: string | null } | { ok: false; error: string };

/** A device name as typed: trimmed; blank means "back to the default" (null). */
export function cleanDeviceName(raw: string): CleanName {
  const name = raw.trim();
  if (name === "") return { ok: true, value: null };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f]/.test(name)) {
    return { ok: false, error: "The device name can't contain line breaks or tabs." };
  }
  if ([...name].length > MAX_DEVICE_NAME) {
    return { ok: false, error: `Keep the device name to ${MAX_DEVICE_NAME} characters or fewer.` };
  }
  return { ok: true, value: name };
}

/** Default base: `$XDG_CONFIG_HOME` or `~/.config`. */
export function defaultConfigBase(): string {
  return process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
}

function parse(text: string): Settings {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ...DEFAULT_SETTINGS };
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const [k, def] of Object.entries(DEFAULT_SETTINGS)) {
    const v = (raw as Record<string, unknown>)[k];
    if (v === undefined) continue;
    const ok = def === null ? v === null || typeof v === "string" : typeof v === typeof def;
    if (ok) out[k] = v;
  }
  return out as unknown as Settings;
}

export class SettingsStore {
  private readonly path: string;
  private cache: Settings | null = null;

  constructor(configBase: string = defaultConfigBase()) {
    this.path = join(configBase, "lightsound", "settings.json");
  }

  settingsPath(): string {
    return this.path;
  }

  get(): Settings {
    if (!this.cache) {
      let text = "";
      try {
        text = readFileSync(this.path, "utf8");
      } catch {
        /* missing: defaults */
      }
      this.cache = text ? parse(text) : { ...DEFAULT_SETTINGS };
    }
    return { ...this.cache };
  }

  /** Merges the patch and writes atomically (temp file, then rename). */
  update(patch: Partial<Settings>): Settings {
    const next: Settings = { ...this.get(), ...patch };
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(next, null, 2));
    renameSync(tmp, this.path);
    this.cache = next;
    return { ...next };
  }
}
