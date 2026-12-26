import type { Limits, LimitStore } from "./budget";

/** Snake_case, as in 0.x: old settings files are still read. What isn't listed here is dropped at the next save. */
export interface Settings {
  /** The user's own Spotify Web API Client ID. */
  client_id: string | null;
  close_to_tray: boolean;
  /** 0..=65535. */
  volume: number;
  /** Name shown in Spotify Connect; null uses the default. */
  device_name: string | null;
  /** Most disk space Chromium's cache (played songs, covers) may use, one of `DISK_CACHE_MB`. */
  disk_cache_mb: number;
  /** Set once the 0.x sign-in has been migrated (1.0 only). */
  migrated_from_legacy: boolean;
  /** Spotify's limits in force when the app was closed; see `Budget`. */
  limits: Limits;
  /** Where the window was (Linux). */
  window: WindowPlace | null;
}

export interface WindowPlace { x: number; y: number; width: number; height: number; maximized: boolean }

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  client_id: null,
  close_to_tray: false,
  volume: 65535 >> 1,
  device_name: null,
  disk_cache_mb: 150,
  migrated_from_legacy: false,
  limits: Object.freeze({}),
  window: null,
});

/** The limits offered in Settings. Smaller ones would leave out long songs: one file may take an eighth. */
export const DISK_CACHE_MB: readonly number[] = [100, 150, 300, 500, 1000];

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

function place(v: unknown): WindowPlace | null {
  const o = (v ?? {}) as Partial<Record<keyof WindowPlace, unknown>>;
  const { x, y, width, height } = o;
  if (![x, y, width, height].every(Number.isFinite)) return null;
  return { x, y, width, height, maximized: o.maximized === true } as WindowPlace;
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
  if (!DISK_CACHE_MB.includes(out.disk_cache_mb as number)) out.disk_cache_mb = DEFAULT_SETTINGS.disk_cache_mb;
  out.window = place((raw as Record<string, unknown>).window);
  out.limits = Object.fromEntries(Object.entries(out.limits ?? {}).filter(([, until]) => typeof until === "number"));
  return out as unknown as Settings;
}

/** Lets the limits survive a restart. */
export const limitStore = (settings: SettingsStore): LimitStore => ({
  load: () => settings.get().limits,
  save: (limits) => void settings.update({ limits }),
});

/** Where the JSON text lives: a file on Linux (electron/settingsFile.ts), Rust commands on Windows. */
export interface SettingsIo {
  /** The stored text, or null when there is none yet. */
  read(): string | null;
  write(text: string): void;
}

export class SettingsStore {
  private cache: Settings | null = null;

  constructor(private readonly io: SettingsIo) {}

  get(): Settings {
    if (!this.cache) {
      const text = this.io.read();
      this.cache = text ? parse(text) : { ...DEFAULT_SETTINGS };
    }
    return { ...this.cache };
  }

  /** Merges the patch and writes the whole file. */
  update(patch: Partial<Settings>): Settings {
    const next: Settings = { ...this.get(), ...patch };
    this.io.write(JSON.stringify(next, null, 2));
    this.cache = next;
    return { ...next };
  }
}
