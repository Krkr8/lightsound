import { join } from "node:path";
import type { SettingsStore } from "./settings";
import type { Token } from "./types";

export interface MigrateIo {
  /** Runs `secret-tool`; resolves null when it finds nothing. */
  secretTool(args: string[]): Promise<string | null>;
  rmrf(p: string): Promise<void>;
}

/** The part of the token store migration needs. */
export interface TokenSink {
  save(kind: "webapi" | "metadata", t: Token): void | Promise<void>;
}

function parseLegacy(secret: string | null): Token | null {
  if (!secret) return null;
  try {
    const j = JSON.parse(secret) as Record<string, unknown>;
    if (
      typeof j.access !== "string" ||
      typeof j.refresh !== "string" ||
      typeof j.expires_at !== "number" ||
      !Array.isArray(j.scopes)
    ) {
      return null;
    }
    return { access: j.access, refresh: j.refresh, expiresAt: j.expires_at, scopes: j.scopes.map(String) };
  } catch {
    return null;
  }
}

/**
 * One-time move of a 0.x install: its keyring token goes into the token store and the old
 * hidden-browser profile is removed. 'none' means there was nothing to migrate (or it already
 * ran); the app then shows the sign-in screen. Nothing is changed unless the token was usable.
 */
export async function migrateFromLegacy(
  io: MigrateIo,
  tokens: TokenSink,
  settings: SettingsStore,
  cacheDir: string,
): Promise<"migrated" | "none" | "failed"> {
  if (settings.get().migrated_from_legacy) return "none";
  try {
    const secret = await io.secretTool(["lookup", "service", "lightsound", "username", "webapi"]);
    const token = parseLegacy(secret);
    if (!token) return "none";
    await tokens.save("webapi", token);
  } catch {
    return "failed";
  }
  // The token is safe from here on; the rest is best effort and a re-run is harmless.
  try {
    await io.rmrf(join(cacheDir, "engine-profile"));
  } catch (e) {
    console.warn("could not remove the old engine profile:", (e as Error).message);
  }
  try {
    settings.update({ migrated_from_legacy: true });
  } catch (e) {
    console.warn("could not record the migration:", (e as Error).message);
  }
  return "migrated";
}
