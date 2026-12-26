import { LIKED } from "../../core/models";
import { SvelteMap } from "svelte/reactivity";
import type { PlayerState } from "./ipc";
import { library } from "./library.svelte";

/** Names of playlists, albums and artists opened so far: most aren't in the library. */
const opened = new SvelteMap<string, string>();
export function rememberName(uri: string, name: string): void {
  opened.set(uri, name);
}

/** The name of what the player plays from; null when there is none or it isn't known. */
export function contextName(s: Pick<PlayerState, "contextUri" | "album" | "albumUri" | "artists">): string | null {
  const uri = s.contextUri;
  if (!uri) return null;
  if (uri === LIKED) return "Liked Songs";
  if (uri === s.albumUri) return s.album;
  const named = (list: { uri: string; name: string }[]) => list.find((x) => x.uri === uri)?.name;
  return named(s.artists) ?? named(library.playlists) ?? named(library.albums.map((a) => a.album)) ?? named(library.artists) ?? opened.get(uri) ?? null;
}
