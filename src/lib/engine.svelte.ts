import { api, events, type EngineName, type EngineStatus } from "./ipc";

export const RECONNECT_MESSAGE = "Reconnect your library to turn on playback.";

/** One-line player status for the player bar; null when there is nothing to say. */
export function engineMessage(status: EngineStatus | null, needsReconnect: boolean): string | null {
  if (status?.state === "ready") return null;
  // A missing browser can't be fixed by reconnecting, so its install hint wins.
  if (status?.state === "no_browser") return status.message;
  if (needsReconnect) return RECONNECT_MESSAGE;
  if (!status) return null;
  return status.state === "starting" ? "Starting the player…" : status.message;
}

/** Play controls are off only while the hidden-browser player can't take commands. */
/**
 * Play controls are off while this computer's browser engine isn't ready, unless another device
 * (phone, speaker…) is playing: then commands go to that device and must stay available.
 */
export function controlsBlocked(
  status: EngineStatus | null,
  engine: EngineName | null,
  remoteDevice: string | null = null,
): boolean {
  if (remoteDevice) return false;
  return engine === "browser" && status !== null && status.state !== "ready";
}

/** Player engine status and the engine choice it applies to. */
export class EngineStore {
  status = $state<EngineStatus | null>(null);
  /** The engine running now (saved changes apply after a restart, so this is read once). */
  engine = $state<EngineName | null>(null);

  /** Starts following the engine; returns a function that stops it. */
  init(): () => void {
    let heard = false;
    const unlisten = events.onEngineStatus((s) => {
      heard = true;
      this.status = s;
    });
    api.engineStatus().then((s) => { if (!heard) this.status = s; }).catch(() => {});
    api.getSettings().then((s) => (this.engine = s.engine)).catch(() => {});
    return () => { unlisten.then((f) => f()).catch(() => {}); };
  }
}

export const engine = new EngineStore();
