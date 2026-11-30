/** Where playback commands go. Ported from 0.x `commands.rs`, minus the librespot engine. */

export const APP_NAME = "LightSound";

/** A Connect device with this computer's name: the custom one if set, else the default. */
export function isOwnDevice(name: string, custom: string | null = null): boolean {
  if (custom !== null) return name === custom;
  return name === APP_NAME || name.startsWith(`${APP_NAME} on `);
}

export type Target =
  /** Another Connect device is playing: send commands to "the active device". */
  | { kind: "active" }
  /** The Web Playback SDK player on this computer. */
  | { kind: "local"; deviceId: string }
  /** The SDK player has not reported its device id yet. */
  | { kind: "not-ready" };

export function chooseTarget(remoteActive: boolean, engineDevice: string | null): Target {
  if (remoteActive) return { kind: "active" };
  if (engineDevice) return { kind: "local", deviceId: engineDevice };
  return { kind: "not-ready" };
}

/** A Client ID is 32 hex characters; surrounding whitespace is forgiven. */
export function validateClientId(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const id = raw.trim();
  if (!/^[0-9a-fA-F]{32}$/.test(id)) {
    return { ok: false, error: "That doesn't look like a Client ID. It is 32 characters of 0-9 and a-f." };
  }
  return { ok: true, value: id };
}
