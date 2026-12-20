import { toPlayerState, type CurrentPlayback, type PlayerState } from "./models";
import type { Runtime } from "./commands";

export const IDLE_MS = 45_000;
export const PLAYING_MS = 60_000;
export const BURST_MS = 5_000;
export const BURST_FOR_MS = 60_000;
/** Spotify needs a moment before it reports what a command changed. */
export const POKE_MS = 400;
/** How long after a song should have ended to look for the next one. */
export const SONG_END_MS = 1_000;

/**
 * How long to wait before the next automatic poll; null means paused.
 * Burst (Devices panel opened or playback transferred) 5 s; this computer playing 60 s;
 * visible and idle 45 s; hidden and idle paused; rate-limited waits until `blockedUntil`.
 * With the window visible, the end of another device's song (`songEndsIn`) brings the poll forward.
 */
export function nextPollDelay(s: {
  visible: boolean;
  localPlaying: boolean;
  burstUntil: number;
  blockedUntil: number | null;
  now: number;
  songEndsIn?: number | null;
}): number | null {
  let base: number | null;
  if (s.now < s.burstUntil) base = BURST_MS;
  else if (s.localPlaying) base = PLAYING_MS;
  else if (s.visible) base = IDLE_MS;
  else base = null;
  if (base === null) return null;
  if (s.visible && s.songEndsIn != null) base = Math.min(base, s.songEndsIn);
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
  private lastPollAt = 0;
  private lastPokeAt = -Infinity;
  private pokePending = false;
  /** A command went out while a poll was running: its answer may be older than the command. */
  private outdated = false;
  /** The song whose end was already waited for; one early poll per song, even if it seems stuck there. */
  private endedUri: string | null = null;
  private readonly now: () => number;

  constructor(private readonly d: PollerDeps) {
    this.now = d.now ?? Date.now;
  }

  start(): void {
    this.running = true;
    this.lastPollAt = this.now();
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
  /**
   * An early poll after a command another device has accepted. At most one per 5 s: a poke that
   * comes sooner waits for its turn, so the last command always shows.
   */
  poke(): void {
    if (!this.running) return;
    if (this.inFlight) this.outdated = true;
    if (this.pokePending) return;
    if (nextPollDelay(this.state()) === null) return;
    const t = this.now();
    const wait = Math.max(POKE_MS, this.lastPokeAt + BURST_MS - t);
    this.lastPokeAt = t + wait - POKE_MS;
    this.pokePending = true;
    this.clear();
    this.timer = setTimeout(() => void this.tick(), wait);
  }
  setVisible(v: boolean): void {
    if (v === this.visible) return;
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
    if (this.pokePending) return;
    this.clear();
    const usual = nextPollDelay(this.state());
    if (usual === null) return;
    const song = this.remoteSong();
    const delay = nextPollDelay({ ...this.state(), songEndsIn: song && song.endsAt + SONG_END_MS - this.lastPollAt })!;
    const early = delay < usual ? song!.uri : null;
    // Timed from the last poll, so state changes never postpone it.
    const wait = Math.max(0, this.lastPollAt + delay - this.now());
    this.timer = setTimeout(() => {
      if (early) this.endedUri = early;
      void this.tick();
    }, wait);
  }
  /** The song another device is playing and when it ends, unless its end was already waited for. */
  private remoteSong(): { uri: string; endsAt: number } | null {
    const s = this.d.runtime.remoteActive ? this.d.runtime.lastState : null;
    if (!s?.playing || !s.trackUri || s.durationMs <= 0 || s.trackUri === this.endedUri) return null;
    return { uri: s.trackUri, endsAt: s.updatedAtMs + s.durationMs - s.positionMs };
  }

  private async tick(): Promise<void> {
    this.timer = null;
    if (this.inFlight) return; // a pending poke is scheduled again when that poll ends
    this.pokePending = false;
    this.inFlight = true;
    this.outdated = false;
    this.lastPollAt = this.now();
    try {
      const cp = await this.d.api.currentPlayback({ automatic: true });
      if (!this.outdated) this.apply(cp);
    } catch {
      /* rate-limited or offline: keep what is shown */
    } finally {
      this.inFlight = false;
      if (this.pokePending && !this.timer) this.timer = setTimeout(() => void this.tick(), POKE_MS);
      else this.schedule();
    }
  }

  private apply(cp: CurrentPlayback | null): void {
    const rt = this.d.runtime;
    const other = cp && cp.device.is_active && !(cp.device.id !== null && cp.device.id === rt.engineDeviceId) ? cp : null;
    if (other) {
      rt.remoteActive = true;
      rt.lastState = toPlayerState(other, this.now());
      if (rt.lastState.trackUri !== this.endedUri) this.endedUri = null;
      this.d.emit("player-state", rt.lastState);
    } else if (rt.remoteActive) {
      rt.remoteActive = false;
      rt.lastState = rt.localState ?? emptyState(rt.lastState?.volume ?? 0, this.now());
      this.d.emit("player-state", rt.lastState);
    }
  }
}
