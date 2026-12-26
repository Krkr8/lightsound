/** Sending a page's songs as a plain list, where Spotify can't play the page itself (it is sorted, say). */
import { MAX_LIST, shuffled } from "./shuffleQueue";

/** Songs kept before the chosen one, so "previous" still has somewhere to go. */
const BEFORE = 19;

/**
 * The part of a long list that fits one play request: around the song to start with, or, with shuffle
 * on, that song and random others (Spotify only mixes what it was sent).
 */
export function around(uris: string[], start: string | null, shuffle: boolean, max = MAX_LIST, random: () => number = Math.random): string[] {
  if (uris.length <= max) return uris;
  const i = Math.max(0, start === null ? 0 : uris.indexOf(start));
  if (shuffle) return [uris[i], ...shuffled(uris.filter((_, j) => j !== i), random).slice(0, max - 1)];
  const from = Math.min(Math.max(0, i - BEFORE), uris.length - max);
  return uris.slice(from, from + max);
}
