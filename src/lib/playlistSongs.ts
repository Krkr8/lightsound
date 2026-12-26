import type { Paging, Playlist, PlaylistTrack } from "./ipc";
import { saved } from "./saved";

/** A playlist as it was at the last visit, kept on this computer (PlaylistPage.svelte writes it). */
export interface KeptPlaylist { playlist: Playlist; page: Paging<PlaylistTrack> }
export const playlistKey = (id: string): string => `playlist ${id}`;

/** Songs added since the start, which the kept playlists don't have yet. */
const added = new Map<string, Set<string>>();
export function noteAdded(id: string, uris: string[]): void {
  const set = added.get(id) ?? new Set();
  uris.forEach((u) => set.add(u));
  added.set(id, set);
}
export function noteRemoved(id: string, uris: string[]): void {
  uris.forEach((u) => added.get(id)?.delete(u));
}

/** How many of `uris` each playlist holds, as far as this computer knows; playlists with none are left out. */
export async function holding(ids: string[], uris: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  await Promise.all(ids.map(async (id) => {
    const known = new Set(added.get(id));
    for (const t of (await saved.get<KeptPlaylist>(playlistKey(id)))?.value.page.items ?? []) known.add(t.uri);
    const n = uris.filter((u) => known.has(u)).length;
    if (n) out.set(id, n);
  }));
  return out;
}
