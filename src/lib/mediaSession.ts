import type { PlayerState } from "./ipc";
import { positionAt } from "./player.svelte";

type Action = "play" | "pause" | "nexttrack" | "previoustrack" | "seekto";

/** The slice of `navigator.mediaSession` we use, so tests can fake it. */
export interface MediaSessionLike {
  metadata: MediaMetadata | null;
  playbackState: "none" | "paused" | "playing";
  setActionHandler(action: Action, handler: ((d: { seekTime?: number }) => void) | null): void;
  setPositionState?(s: { duration: number; position: number; playbackRate: number }): void;
}

export interface MediaApi {
  togglePlay(): Promise<unknown>;
  next(): Promise<unknown>;
  prev(): Promise<unknown>;
  seek(positionMs: number): Promise<unknown>;
}

export function metadataFor(s: PlayerState): { title: string; artist: string; album: string; artwork: { src: string }[] } | null {
  if (!s.trackUri) return null;
  return {
    title: s.title ?? "",
    artist: s.artists.map((a) => a.name).join(", "),
    album: s.album ?? "",
    artwork: s.coverUrl ? [{ src: s.coverUrl }] : [],
  };
}

export interface MediaSessionDeps {
  session: MediaSessionLike;
  api: MediaApi;
  get(): PlayerState;
  /** Wall clock in ms; defaults to Date.now. */
  now?(): number;
  makeMetadata?(init: NonNullable<ReturnType<typeof metadataFor>>): MediaMetadata;
}

/**
 * Registers handlers that go through our own commands (so a remote Connect device is controlled too)
 * and returns `sync`, which mirrors the player state into the session. Chromium exposes the session
 * as MPRIS on Linux.
 */
export function installMediaSession(d: MediaSessionDeps): () => void {
  const make = d.makeMetadata ?? ((i) => new MediaMetadata(i));
  const hasTrack = () => d.get().trackUri !== null;
  const swallow = (p: Promise<unknown>) => void p.catch(() => {});
  d.session.setActionHandler("play", () => { if (hasTrack() && !d.get().playing) swallow(d.api.togglePlay()); });
  d.session.setActionHandler("pause", () => { if (hasTrack() && d.get().playing) swallow(d.api.togglePlay()); });
  d.session.setActionHandler("nexttrack", () => { if (hasTrack()) swallow(d.api.next()); });
  d.session.setActionHandler("previoustrack", () => { if (hasTrack()) swallow(d.api.prev()); });
  d.session.setActionHandler("seekto", (e) => {
    if (hasTrack() && typeof e.seekTime === "number") swallow(d.api.seek(Math.round(e.seekTime * 1000)));
  });

  let lastKey = "";
  return () => {
    const s = d.get();
    const m = metadataFor(s);
    const key = m ? JSON.stringify(m) : "";
    if (key !== lastKey) {
      lastKey = key;
      d.session.metadata = m ? make(m) : null;
    }
    d.session.playbackState = !m ? "none" : s.playing ? "playing" : "paused";
    if (m && s.durationMs > 0) {
      try {
        d.session.setPositionState?.({ duration: s.durationMs / 1000, position: positionAt(s, (d.now ?? Date.now)()) / 1000, playbackRate: 1 });
      } catch { /* invalid position */ }
    }
  };
}
