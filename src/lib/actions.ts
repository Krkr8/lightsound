import { api, type PlayerState, type Track } from "./ipc";
import { likes } from "./likes.svelte";
import { library } from "./library.svelte";
import { notify } from "./notify.svelte";
import { queue } from "./queue.svelte";
import { router, routeForUri } from "./router.svelte";
import { menu, type MenuItem } from "./menu.svelte";
import { addMenu } from "./addMenu.svelte";
import { nextPlaylistName } from "./collections";
import { confirm, type PlaylistDetails } from "./dialogs.svelte";
import { noteAdded } from "./playlistSongs";
import { isEpisode } from "../../core/models";
import { webLink, type SpotifyLink } from "../../core/links";
import type { PlaylistSummary } from "./ipc";

/** Runs a backend call and shows its error in the toast. */
export function run(p: Promise<unknown>): void {
  p.catch(notify.error);
}

const songs = (n: number) => (n === 1 ? "1 song" : `${n} songs`);

/** Likes or unlikes a song, with a short confirmation. */
export async function toggleLikedSong(uri: string): Promise<void> {
  await setLiked([uri], !likes.has(uri));
}
export async function setLiked(uris: string[], saved: boolean): Promise<void> {
  try {
    const changed = await likes.set(uris, saved);
    if (uris.every(isEpisode)) return notify.show(saved ? "Saved to your episodes" : "Removed from your episodes");
    library.songLiked(saved, changed);
    const what = uris.length === 1 ? (saved ? "Added" : "Removed") : `${saved ? "Added" : "Removed"} ${songs(changed)}`;
    notify.show(`${what} ${saved ? "to" : "from"} Liked Songs`);
  } catch (e) {
    notify.error(e);
  }
}

/** Spotify's "+" button: saves to Liked Songs; once saved it opens "Add to playlist". */
export function addOrSave(uri: string, opener: HTMLElement): void {
  if (likes.has(uri)) addMenu.open([uri], opener);
  else toggleLikedSong(uri);
}

/** What the heart does for a song or an episode. */
export const saveLabel = (uri: string, saved: boolean): string =>
  saved ? "Add to playlist" : isEpisode(uri) ? "Save to your episodes" : "Add to Liked Songs";

/** `already`: how many of the songs the playlist holds, as far as that is known. */
export async function addToPlaylist(pl: Pick<PlaylistSummary, "id" | "name">, uris: string[], already = 0): Promise<void> {
  if (already > 0) {
    const text = uris.length === 1 ? `This song is already in ${pl.name}.` : `${already} of these ${uris.length} songs ${already === 1 ? "is" : "are"} already in ${pl.name}.`;
    if (!(await confirm.ask({ title: "Already added", text, action: "Add anyway" }))) return;
  }
  try {
    await api.addToPlaylist(pl.id, uris);
    noteAdded(pl.id, uris);
    notify.show(uris.length === 1 ? `Added to ${pl.name}` : `Added ${songs(uris.length)} to ${pl.name}`);
  } catch (e) {
    notify.error(e);
  }
}

/** "Create" → a new private "My Playlist #N", opened right away (optionally with its first songs). */
export async function createPlaylist(first: string[] = []): Promise<void> {
  try {
    const pl = await api.createPlaylist(nextPlaylistName(library.playlists.map((p) => p.name)));
    if (first.length) await api.addToPlaylist(pl.id, first);
    noteAdded(pl.id, first);
    library.playlistSaved(pl, true);
    library.recent = [pl.uri, ...library.recent];
    router.go({ name: "playlist", id: pl.id });
  } catch (e) {
    notify.error(e);
  }
}

export async function savePlaylistDetails(p: PlaylistDetails): Promise<void> {
  await api.editPlaylist(p.id, p.name, p.description);
  library.playlistEdited(p);
}

/** Spotify has no other way to delete a playlist than to take it out of the library; its website can bring it back. */
export async function deletePlaylist(pl: { id: string; uri: string; name: string }): Promise<void> {
  const sure = await confirm.ask({
    title: `Delete ${pl.name}?`,
    text: "It disappears from Your Library. For 90 days you can get it back in your account on spotify.com.",
    action: "Delete",
  });
  if (!sure) return;
  try {
    await api.removeFromLibrary([pl.uri]);
    library.playlists = library.playlists.filter((p) => p.id !== pl.id);
    const here = router.current;
    if (here.name === "playlist" && here.id === pl.id) router.replace({ name: "home" });
    notify.show(`Deleted ${pl.name}`);
  } catch (e) {
    notify.error(e);
  }
}

/** Spotify takes one song per request, so a long list would use up a good part of a day's requests. */
export const QUEUE_MOST = 50;

export async function addToQueue(...uris: string[]): Promise<void> {
  let done = 0;
  try {
    for (const uri of uris) {
      await api.addToQueue(uri);
      done++;
    }
    notify.show(uris.length === 1 ? "Added to queue" : `Added ${songs(done)} to queue`);
  } catch (e) {
    if (done) notify.show(`Added only ${done} of ${uris.length} songs. ${String(e).replace(/^Error: /, "")}`);
    else notify.error(e);
  }
  if (done) queue.refresh();
}

export async function copyLinks(uris: string[]): Promise<void> {
  const links = uris.map(webLink).filter((l) => l !== null);
  try {
    await navigator.clipboard.writeText(links.join("\n"));
    notify.show(links.length === 1 ? "Link copied" : `${links.length} links copied`);
  } catch {
    notify.show("Couldn't copy the link.");
  }
}

/** Opens what a Spotify link points to; a song opens its album, with the song marked. */
export async function openLink(link: SpotifyLink): Promise<void> {
  if (link.kind !== "track") return router.go({ name: link.kind, id: link.id });
  try {
    const t = await api.track(link.id);
    if (t.album?.id) router.go({ name: "album", id: t.album.id, song: t.uri });
    else playInAlbum(t);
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

type Point = { clientX: number; clientY: number };
/** Entries that only make sense where the songs are shown ("Remove from this playlist"). */
export type MoreItems = () => MenuItem[];

/** Right-click on a song, wherever it is shown, or on several that are picked. */
export function openSongMenu(e: MouseEvent, t: MenuSong | MenuSong[] | null, more?: MoreItems): void {
  if (!t) return;
  e.preventDefault();
  e.stopPropagation();
  showSongMenu(e, t, more);
}

/** A song's "…" button: the same menu, below the button. */
export function openSongMenuAt(el: HTMLElement, t: MenuSong | MenuSong[], more?: MoreItems): void {
  const b = el.getBoundingClientRect();
  showSongMenu({ clientX: b.left, clientY: b.bottom }, t, more);
}

/** Most places don't know yet whether the song is liked: ask, and the open menu follows the answer. */
function showSongMenu(at: Point, t: MenuSong | MenuSong[], more?: MoreItems): void {
  const list = Array.isArray(t) ? t : [t];
  likes.ensure(list.filter((s) => !s.is_local).map((s) => s.uri));
  menu.open(at, () => songsMenu(list, at, more?.()));
}

export const trackMenu = (t: MenuSong): MenuItem[] => songsMenu([t], { clientX: 0, clientY: 0 });

function songsMenu(list: MenuSong[], at: Point, more: MenuItem[] = []): MenuItem[] {
  const [t] = list;
  const one = list.length === 1;
  const uris = list.filter((s) => !s.is_local).map((s) => s.uri);
  const local = uris.length === 0;
  const items: MenuItem[] = [
    {
      label: one ? "Add to queue" : `Add ${songs(uris.length)} to queue`, action: () => addToQueue(...uris),
      disabled: local || uris.length > QUEUE_MOST,
    },
    { label: "Add to playlist…", action: () => addMenu.open(uris, { x: at.clientX, y: at.clientY }), disabled: local },
  ];
  if (one) {
    const artists = t.artists.filter((a) => a.uri);
    artists.forEach((a, i) =>
      items.push({ label: artists.length === 1 ? "Go to artist" : `Go to ${a.name}`, action: () => goToUri(a.uri), divider: i === 0 }),
    );
    if (t.album?.uri) items.push({ label: "Go to album", action: () => goToUri(t.album?.uri), divider: artists.length === 0 });
  }
  const liked = !local && uris.every((u) => likes.has(u));
  items.push({
    label: `${liked ? "Remove from" : "Save to"} your ${uris.length && uris.every(isEpisode) ? "episodes" : "Liked Songs"}`,
    action: () => setLiked(uris, !liked),
    disabled: local,
    divider: true,
  });
  items.push(...more);
  items.push({ label: one ? "Copy link" : "Copy links", action: () => copyLinks(uris), disabled: local, divider: true });
  return items;
}
