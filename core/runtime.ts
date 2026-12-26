import type { PlayerState } from "./models";

/** Live state the poller and the SDK reports keep up to date. */
export interface Runtime {
  /** Device id of this computer's SDK player; null until it reports ready. */
  engineDeviceId: string | null;
  /** Another Connect device is the one playing. */
  remoteActive: boolean;
  /** Last state shown in the player bar. */
  lastState: PlayerState | null;
  /** Latest state from this computer's SDK player, kept while a remote device owns the bar. */
  localState: PlayerState | null;
  /** Songs last started as a plain list (Liked Songs, a shuffled queue): Spotify can't say what such a list holds. */
  list?: string[] | null;
  /** The page those songs came from (an album, playlist or artist URI, or `LIKED`). */
  listFrom?: string | null;
  /** Songs added with "Add to queue" that haven't played yet, oldest first. */
  added?: string[];
  /** The song shown is the one from last time (`LastSong`): the player here has to be told to load it. */
  resume?: boolean;
}

/** Where the song shown in the bar is now. */
export function positionNow(s: PlayerState): number {
  const pos = s.positionMs + (s.playing ? Math.max(0, Date.now() - s.updatedAtMs) : 0);
  return s.durationMs > 0 ? Math.min(pos, s.durationMs) : pos;
}

/** A plain list has no context of its own; while one of its songs plays, it counts as the page it was started from. */
export function withListContext(rt: Runtime, s: PlayerState): PlayerState {
  if (s.contextUri || !rt.listFrom || !s.trackUri || !rt.list?.includes(s.trackUri)) return s;
  return { ...s, contextUri: rt.listFrom };
}
