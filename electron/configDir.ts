import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** `$XDG_CONFIG_HOME`, or `~/.config`. */
export function configBase(env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  return env.XDG_CONFIG_HOME || join(home, ".config");
}

/** The folder for everything: settings, sign-ins, the last song, Chromium's profile. */
export function configDir(env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  return join(configBase(env, home), "lightsound");
}

const SIGN_IN = "tokens.bin";

/**
 * Up to 1.4 the sign-ins and the profile were always in `~/.config`, even with XDG_CONFIG_HOME set.
 * Moves them over once; what the new folder already has stays.
 */
export function moveOldProfile(to: string, from: string): boolean {
  if (to === from || existsSync(join(to, SIGN_IN)) || !existsSync(join(from, SIGN_IN))) return false;
  mkdirSync(to, { recursive: true });
  // The sign-in last: until it has moved, the next start tries again.
  const names = readdirSync(from).filter((n) => n !== SIGN_IN && !n.startsWith("Singleton"));
  for (const name of [...names, SIGN_IN]) {
    if (existsSync(join(to, name))) continue;
    try {
      renameSync(join(from, name), join(to, name));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
      cpSync(join(from, name), join(to, name), { recursive: true });
      rmSync(join(from, name), { recursive: true, force: true });
    }
  }
  return true;
}
