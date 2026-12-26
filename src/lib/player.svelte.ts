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
    contextUri: null,
  };
}

/** Playback position at wall-clock time `now`, interpolated from the last event. */
export function positionAt(s: PlayerState, now: number): number {
  // `now` only ticks once a second while playing, so right after a change it can be older than the state.
  const pos = s.playing ? s.positionMs + Math.max(0, now - s.updatedAtMs) : s.positionMs;
  return Math.max(0, Math.min(pos, s.durationMs || pos));
}

class PlayerStore {
  state = $state<PlayerState>(emptyState());
  now = $state(Date.now());
  position = $derived(positionAt(this.state, this.now));
  /** The song and artist on screen: they stay put while the page is hidden, so nothing is looked up for songs nobody sees. */
  shown = $state.raw<{ trackUri: string | null; artistId: string | null }>({ trackUri: null, artistId: null });

  /** Brings `shown` up to date. Called while the page is visible. */
  show(): void {
    const trackUri = this.state.trackUri;
    const artistId = this.state.artists[0]?.uri?.split(":")[2] ?? null;
    if (trackUri !== this.shown.trackUri || artistId !== this.shown.artistId) this.shown = { trackUri, artistId };
  }
}

export const player = new PlayerStore();
