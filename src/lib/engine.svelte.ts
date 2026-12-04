import { api, events, type EngineStatus } from "./ipc";

export const RECONNECT_MESSAGE = "Reconnect your library to turn on playback.";

/** One-line player status for the player bar; null when there is nothing to say. */
export function engineMessage(status: EngineStatus | null, needsReconnect: boolean): string | null {
  if (status?.state === "ready") return null;
  if (needsReconnect) return RECONNECT_MESSAGE;
  if (!status) return null;
  return status.state === "starting" ? "Starting the player…" : status.message;
}

/**
 * Play controls are off while this computer's player isn't ready, unless another device
 * (phone, speaker…) is playing: then commands go to that device and must stay available.
 */
export function controlsBlocked(status: EngineStatus | null, remoteDevice: string | null = null): boolean {
  if (remoteDevice) return false;
  return status !== null && status.state !== "ready";
}

/** Status of the Spotify player in this window. */
export class EngineStore {
  status = $state<EngineStatus | null>(null);

  /** Starts following the engine; returns a function that stops it. */
  init(): () => void {
    let heard = false;
    const unlisten = events.onEngineStatus((s) => {
      heard = true;
      this.status = s;
    });
    // Fills a blank only: an event, or a status set in this window (no Widevine), is newer.
    api.engineStatus().then((s) => { if (!heard && this.status === null) this.status = s; }).catch(() => {});
    return () => { unlisten.then((f) => f()).catch(() => {}); };
  }
}

export const engine = new EngineStore();
