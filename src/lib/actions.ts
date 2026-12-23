import { api, type PlayerState, type Track } from "./ipc";
import { likes } from "./likes.svelte";
import { library } from "./library.svelte";
import { notify } from "./notify.svelte";
import { queue } from "./queue.svelte";
import { router, routeForUri } from "./router.svelte";
import { menu, type MenuItem } from "./menu.svelte";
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

/** What the song menu needs to know about a song. */
export type MenuSong = Pick<Track, "uri" | "artists" | "album" | "is_local">;

/** The song in the player bar, for its menu; null when nothing is playing. */
export function nowPlayingSong(s: PlayerState): MenuSong | null {
  if (!s.trackUri) return null;
  return {
    uri: s.trackUri,
    artists: s.artists.map((a) => ({ id: null, name: a.name, uri: a.uri || null })),
    album: s.albumUri ? { id: null, name: s.album ?? "", uri: s.albumUri, images: [] } : null,
    is_local: s.trackUri.startsWith("spotify:local:"),
  };
}

/** Right-click on a song, wherever it is shown. */
export function openSongMenu(e: MouseEvent, t: MenuSong | null): void {
  if (!t) return;
  e.preventDefault();
  e.stopPropagation();
  showSongMenu(e, t);
}

/** A song's "…" button: the same menu, below the button. */
export function openSongMenuAt(el: HTMLElement, t: MenuSong): void {
  const b = el.getBoundingClientRect();
  showSongMenu({ clientX: b.left, clientY: b.bottom }, t);
}

/** Most places don't know yet whether the song is liked: ask, and the open menu follows the answer. */
function showSongMenu(at: { clientX: number; clientY: number }, t: MenuSong): void {
  if (!t.is_local) likes.ensure([t.uri]);
  menu.open(at, () => trackMenu(t));
}

export function trackMenu(t: MenuSong): MenuItem[] {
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
