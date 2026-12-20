import type { PlayerState } from "./ipc";

export function emptyState(): PlayerState {
  return {
    trackUri: null,
    title: null,
    artists: [],
    album: null,
    albumUri: null,
    coverUrl: null,
    playing: false,
    positionMs: 0,
    durationMs: 0,
    volume: 32767,
    shuffle: false,
    repeat: "off",
    updatedAtMs: 0,
    device: null,
  };
}

/** Playback position at wall-clock time `now`, interpolated from the last event. */
export function positionAt(s: PlayerState, now: number): number {
  // `now` only ticks while playing, so right after a resume it is still the time of the pause.
  const pos = s.playing ? s.positionMs + Math.max(0, now - s.updatedAtMs) : s.positionMs;
  return Math.max(0, Math.min(pos, s.durationMs || pos));
}

class PlayerStore {
  state = $state<PlayerState>(emptyState());
  now = $state(Date.now());
  position = $derived(positionAt(this.state, this.now));
}

export const player = new PlayerStore();
