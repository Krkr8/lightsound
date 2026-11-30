import { api, type Track } from "./ipc";
import { likes } from "./likes.svelte";
import { library } from "./library.svelte";
import { notify } from "./notify.svelte";
import { queue } from "./queue.svelte";
import { router, routeForUri } from "./router.svelte";
import type { MenuItem } from "./menu.svelte";
import { addMenu } from "./addMenu.svelte";
import { nextPlaylistName } from "./collections";
import type { PlaylistSummary } from "./ipc";

/** Runs a backend call and shows its error in the toast. */
export function run(p: Promise<unknown>): void {
  p.catch(notify.error);
}

/** Likes or unlikes a song, with a short confirmation. */
export async function toggleLikedSong(uri: string): Promise<void> {
  try {
    const saved = await likes.toggle(uri);
    library.songLiked(saved);
    notify.show(saved ? "Added to Liked Songs" : "Removed from Liked Songs");
  } catch (e) {
    notify.error(e);
  }
}

/** Spotify's "+" button: saves to Liked Songs; once saved it opens "Add to playlist". */
export function addOrSave(uri: string, opener: HTMLElement): void {
  if (likes.has(uri)) addMenu.open(uri, opener);
  else toggleLikedSong(uri);
}

export async function addTrackToPlaylist(pl: PlaylistSummary, uri: string): Promise<void> {
  try {
    await api.addToPlaylist(pl.id, [uri]);
    notify.show(`Added to ${pl.name}`);
  } catch (e) {
    notify.error(e);
  }
}

/** "Create" → a new private "My Playlist #N", opened right away (optionally with a first song). */
export async function createPlaylist(firstUri?: string): Promise<void> {
  try {
    const pl = await api.createPlaylist(nextPlaylistName(library.playlists.map((p) => p.name)));
    if (firstUri) await api.addToPlaylist(pl.id, [firstUri]);
    library.playlists = [pl, ...library.playlists];
    library.recent = [pl.uri, ...library.recent];
    router.go({ name: "playlist", id: pl.id });
  } catch (e) {
    notify.error(e);
  }
}

export async function addToQueue(uri: string): Promise<void> {
  try {
    await api.addToQueue(uri);
    notify.show("Added to queue");
    queue.refresh();
  } catch (e) {
    notify.error(e);
  }
}

export function goToUri(uri: string | null | undefined): void {
  const route = uri ? routeForUri(uri) : null;
  if (route) router.go(route);
}

/** Plays a song inside its album (so "next" continues the album), or alone if it has none. */
export function playInAlbum(t: Track): void {
  run(t.album?.uri ? api.playContext(t.album.uri, t.uri) : api.playTracks([t.uri], t.uri));
}

export function trackMenu(t: Track): MenuItem[] {
  const artists = t.artists.filter((a) => a.uri);
  const liked = likes.has(t.uri);
  const items: MenuItem[] = [{ label: "Add to queue", action: () => addToQueue(t.uri), disabled: t.is_local }];
  artists.forEach((a, i) =>
    items.push({ label: artists.length === 1 ? "Go to artist" : `Go to ${a.name}`, action: () => goToUri(a.uri), divider: i === 0 }),
  );
  if (t.album?.uri) items.push({ label: "Go to album", action: () => goToUri(t.album?.uri), divider: artists.length === 0 });
  items.push({
    label: liked ? "Remove from your Liked Songs" : "Save to your Liked Songs",
    action: () => toggleLikedSong(t.uri),
    disabled: t.is_local,
    divider: true,
  });
  return items;
}
