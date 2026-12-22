import type { PlayerState } from "./ipc";
import { positionAt } from "./player.svelte";

/** A timer may fire a moment early; aim just past the target so it never has to fire twice. */
const PAST_MS = 5;

/** The next whole second of the song: when the time in the player bar changes. */
export const nextSecond = (positionMs: number): number => (Math.floor(positionMs / 1000) + 1) * 1000;

/**
 * Calls `tick` each time the playing song `s` reaches the position `next(position)` gives; null
 * ends it. Sleeping until something on screen changes costs far less than a fast fixed timer.
 * Returns a stop function; start again when the state changes (pause, seek, new song).
 */
export function followSong(s: PlayerState, next: (positionMs: number) => number | null, tick: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = () => {
    const position = positionAt(s, Date.now());
    const target = next(position);
    if (!s.playing || target === null || (s.durationMs > 0 && position >= s.durationMs)) return;
    timer = setTimeout(() => {
      tick();
      arm();
    }, Math.max(0, target - position) + PAST_MS);
  };
  arm();
  return () => clearTimeout(timer);
}
