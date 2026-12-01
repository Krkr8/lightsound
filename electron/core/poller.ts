import { toPlayerState, type CurrentPlayback, type PlayerState } from "./models";
import type { Runtime } from "../commands";

export const IDLE_MS = 45_000;
export const PLAYING_MS = 60_000;
export const BURST_MS = 5_000;
export const BURST_FOR_MS = 60_000;

/**
 * How long to wait before the next automatic poll; null means paused.
 * Burst (Devices panel opened or playback transferred) 5 s; this computer playing 60 s;
 * visible and idle 45 s; hidden and idle paused; rate-limited waits until `blockedUntil`.
 */
export function nextPollDelay(s: {
  visible: boolean;
  localPlaying: boolean;
  burstUntil: number;
  blockedUntil: number | null;
  now: number;
}): number | null {
  let base: number | null;
  if (s.now < s.burstUntil) base = BURST_MS;
  else if (s.localPlaying) base = PLAYING_MS;
  else if (s.visible) base = IDLE_MS;
  else base = null;
  if (base === null) return null;
  if (s.blockedUntil !== null && s.blockedUntil > s.now) return Math.max(base, s.blockedUntil - s.now);
  return base;
}

export function emptyState(volume = 0, nowMs = 0): PlayerState {
  return {
    trackUri: null, title: null, artists: [], album: null, albumUri: null, coverUrl: null, playing: false,
    positionMs: 0, durationMs: 0, volume, shuffle: false, repeat: "off", updatedAtMs: nowMs, device: null,
  };
}

export interface PollerDeps {
  api: { currentPlayback(o: { automatic: boolean }): Promise<CurrentPlayback | null> };
  runtime: Runtime;
  emit(event: string, payload: unknown): void;
  budget: { readonly blockedUntil: number | null };
  now?: () => number;
}

/** Watches for another Connect device taking over, and is the only place that switches the bar between devices. */
export class Poller {
  private visible = true;
  private localPlaying = false;
  private burstUntil = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private inFlight = false;
  private readonly now: () => number;

  constructor(private readonly d: PollerDeps) {
    this.now = d.now ?? Date.now;
  }

  start(): void {
    this.running = true;
    this.schedule();
  }
  stop(): void {
    this.running = false;
    this.clear();
  }
  /** Polls every 5 s for the next minute. */
  burst(): void {
    this.burstUntil = this.now() + BURST_FOR_MS;
    this.schedule();
  }
  /** One early poll shortly after a command aimed at another device. */
  poke(): void {
    if (!this.running) return;
    const delay = nextPollDelay(this.state());
    if (delay === null) return;
    this.clear();
    this.timer = setTimeout(() => void this.tick(), Math.min(delay, 400));
  }
  setVisible(v: boolean): void {
    this.visible = v;
    this.schedule();
  }
  setLocalPlaying(v: boolean): void {
    if (v === this.localPlaying) return;
    this.localPlaying = v;
    this.schedule();
  }

  private state() {
    return {
      visible: this.visible,
      localPlaying: this.localPlaying,
      burstUntil: this.burstUntil,
      blockedUntil: this.d.budget.blockedUntil,
      now: this.now(),
    };
  }
  private clear(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
  private schedule(): void {
    if (!this.running) return;
    this.clear();
    const delay = nextPollDelay(this.state());
    if (delay === null) return;
    this.timer = setTimeout(() => void this.tick(), delay);
  }

  private async tick(): Promise<void> {
    this.timer = null;
    if (this.inFlight) return;
    this.inFlight = true;
    try {
      const cp = await this.d.api.currentPlayback({ automatic: true });
      this.apply(cp);
    } catch {
      /* rate-limited or offline: keep what is shown */
    } finally {
      this.inFlight = false;
      this.schedule();
    }
  }

  private apply(cp: CurrentPlayback | null): void {
    const rt = this.d.runtime;
    const other = cp && cp.device.is_active && !(cp.device.id !== null && cp.device.id === rt.engineDeviceId) ? cp : null;
    if (other) {
      rt.remoteActive = true;
      rt.lastState = toPlayerState(other, this.now());
      this.d.emit("player-state", rt.lastState);
    } else if (rt.remoteActive) {
      rt.remoteActive = false;
      rt.lastState = rt.localState ?? emptyState(rt.lastState?.volume ?? 0, this.now());
      this.d.emit("player-state", rt.lastState);
    }
  }
}
