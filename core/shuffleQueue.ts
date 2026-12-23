/**
 * "Shuffle queue". Spotify lets apps neither reorder nor clear the queue, so the upcoming songs are
 * started again as one list: the song that is playing (from where it is), then the rest in random order.
 * Songs added with "Add to queue" survive that and play first, in the order they were added.
 */
import type { Paging, Track } from "./models";

/** Songs in one play request. Spotify documents no limit; lists of about 180 are reported to fail. */
export const MAX_LIST = 100;
/** The queue endpoint shows at most this many songs. A full window means that more may follow. */
export const QUEUE_WINDOW = 20;

type Random = () => number;

/** A random order that differs from the one given (with two songs, every other try would change nothing). */
export function shuffled<T>(list: readonly T[], random: Random = Math.random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  if (out.length > 1 && out.every((x, i) => x === list[i])) out.push(out.shift()!);
  return out;
}

const playable = (t: Track) => !t.is_local && t.is_playable !== false;
const isSong = (uri: string) => uri.startsWith("spotify:track:");

/** URIs of the songs that a play request accepts. */
export const songUris = (tracks: Track[]): string[] => tracks.filter(playable).map((t) => t.uri).filter(isSong);

/** How many songs at the front of the queue were added by hand (`added`: the ones this app added, oldest first). */
export function addedInFront(queue: Track[], added: readonly string[]): number {
  const left = [...added];
  let n = 0;
  for (; n < queue.length; n++) {
    const i = left.indexOf(queue[n].uri);
    if (i < 0) break;
    left.splice(i, 1);
  }
  return n;
}

/** The added songs still waiting once `uri` starts: they play in order, so the ones before it are gone too. */
export function stillWaiting(added: string[] | undefined, uri: string | null): string[] {
  return (added ?? []).slice((added ?? []).indexOf(uri ?? "") + 1);
}

/** `current`, then every queued song and as many of `more` as fit, in random order, each once. */
export function mix(current: string, queued: Track[], more: string[], random: Random = Math.random): string[] {
  const next = new Set(songUris(queued));
  next.delete(current);
  const extra = [...new Set(more)].filter((u) => isSong(u) && u !== current && !next.has(u));
  const room = Math.max(0, MAX_LIST - 1 - next.size);
  return [current, ...shuffled([...next, ...shuffled(extra, random).slice(0, room)], random)];
}

/** Songs of a paged list for two requests at most: the first page and a random other one. */
export async function sampleList(load: (offset: number) => Promise<Paging<Track>>, random: Random = Math.random): Promise<Track[]> {
  const first = await load(0);
  const size = first.limit || first.items.length;
  const others = first.next && size > 0 ? Math.ceil(first.total / size) - 1 : 0;
  if (others < 1) return first.items;
  const other = await load((1 + Math.floor(random() * others)) * size);
  return [...first.items, ...other.items];
}
