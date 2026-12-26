import { LIKED } from "../../core/models";
import { addToQueue, copyLinks, deletePlaylist, goToUri, run, QUEUE_MOST } from "./actions";
import { catalogue } from "./catalogue";
import { editPlaylist } from "./dialogs.svelte";
import { api, type ArtistRef, type PlaylistSummary } from "./ipc";
import { library } from "./library.svelte";
import { plainText } from "./format";
import { likes } from "./likes.svelte";
import { menu, type MenuItem } from "./menu.svelte";
import { notify } from "./notify.svelte";

/** An album, artist or playlist, wherever it is shown. */
export interface Item {
  kind: "album" | "artist" | "playlist";
  id: string;
  uri: string;
  name: string;
  /** Of an album. */
  artists?: Pick<ArtistRef, "uri">[];
  /** Of a playlist that may not be in the library. */
  owner?: { id: string };
}

type Basics = { id: string; uri: string; name: string };
export const albumItem = ({ id, uri, name, artists }: Basics & { artists?: Item["artists"] }): Item => ({ kind: "album", id, uri, name, artists });
export const artistItem = ({ id, uri, name }: Basics): Item => ({ kind: "artist", id, uri, name });
export const playlistItem = ({ id, uri, name, owner }: Basics & { owner: { id: string } }): Item => ({ kind: "playlist", id, uri, name, owner });

const inLibrary = (i: Item): boolean => (i.kind === "playlist" ? library.playlists.some((p) => p.id === i.id) : likes.has(i.uri));
export const isOwn = (i: Pick<Item, "id" | "owner">): boolean => {
  const owner = i.owner ?? library.playlists.find((p) => p.id === i.id)?.owner;
  return !!library.me && owner?.id === library.me.id;
};

/** Saves an album or playlist, or follows an artist; or the other way round. The library list follows at once. */
export async function toggleSaved(i: Item): Promise<void> {
  try {
    if (i.kind === "playlist") {
      const known = library.playlists.find((p) => p.id === i.id);
      await (known ? api.removeFromLibrary([i.uri]) : api.saveToLibrary([i.uri]));
      if (known) library.playlistSaved(known, false);
      else {
        const { snapshot_id: _s, items, ...p } = await api.playlist(i.id);
        library.playlistSaved({ ...p, items: items && { total: items.total } } satisfies PlaylistSummary, true);
      }
      return notify.show(known ? "Removed from Your Library" : "Saved to Your Library");
    }
    const now = await likes.toggle(i.uri);
    if (i.kind === "artist") {
      library.artistFollowed(await catalogue.artist(i.id), now);
      return notify.show(now ? `Following ${i.name}` : `Unfollowed ${i.name}`);
    }
    const { tracks: _t, copyrights: _c, ...summary } = await catalogue.album(i.id);
    library.albumSaved(summary, now);
    notify.show(now ? "Saved to Your Library" : "Removed from Your Library");
  } catch (e) {
    notify.error(e);
  }
}

async function queueAll(i: Item): Promise<void> {
  try {
    const page = i.kind === "album" ? (await catalogue.album(i.id)).tracks : await api.playlistTracks(i.id);
    if (page && page.total > QUEUE_MOST) return notify.show(`Only albums and playlists with up to ${QUEUE_MOST} songs can be added to the queue.`);
    const uris = (page?.items ?? []).filter((t) => !t.is_local && t.is_playable !== false).map((t) => t.uri);
    if (uris.length) await addToQueue(...uris);
    else notify.show("There is nothing to add.");
  } catch (e) {
    notify.error(e);
  }
}

export function itemMenu(i: Item): MenuItem[] {
  const play: MenuItem = { label: "Play", action: () => run(api.playContext(i.uri)) };
  const copy: MenuItem = { label: "Copy link", action: () => copyLinks([i.uri]), divider: true };
  if (i.kind === "artist") {
    return [play, { label: likes.has(i.uri) ? "Unfollow" : "Follow", action: () => toggleSaved(i) }, copy];
  }
  const items: MenuItem[] = [play, { label: "Add to queue", action: () => queueAll(i) }];
  const artists = i.artists ?? (i.kind === "album" ? library.albums.find((s) => s.album.id === i.id)?.album.artists : undefined);
  const artist = artists?.[0]?.uri;
  if (artist) items.push({ label: "Go to artist", action: () => goToUri(artist) });
  if (i.kind === "playlist" && isOwn(i)) {
    items.push(
      { label: "Edit details", action: () => openEdit(i), divider: true },
      { label: "Delete", action: () => deletePlaylist(i) },
    );
  } else {
    items.push({ label: inLibrary(i) ? "Remove from Your Library" : "Save to Your Library", action: () => toggleSaved(i), divider: true });
  }
  return [...items, copy];
}

/** The dialog needs the current description, which only the library or the page knows. */
export function openEdit(i: Pick<Item, "id" | "name">, description?: string | null): void {
  const known = library.playlists.find((p) => p.id === i.id);
  editPlaylist.open({ id: i.id, name: known?.name ?? i.name, description: description ?? plainText(known?.description ?? "") });
}

/** Liked Songs can be played, and nothing else. */
const likedMenu = (): MenuItem[] => [{ label: "Play", action: () => run(api.playLiked(library.me?.id, [])) }];

function show(at: { clientX: number; clientY: number }, i: Item, opener?: HTMLElement): void {
  if (i.kind !== "playlist") likes.ensure([i.uri]);
  menu.open(at, () => (i.uri === LIKED ? likedMenu() : itemMenu(i)), opener);
}

/** Right-click on a card or library row. */
export function openItemMenu(e: MouseEvent, i: Item): void {
  e.preventDefault();
  e.stopPropagation();
  show(e, i);
}

/** The "…" button of a page: the same menu, below the button. */
export function openItemMenuAt(el: HTMLElement, i: Item): void {
  const b = el.getBoundingClientRect();
  show({ clientX: b.left, clientY: b.bottom }, i, el);
}
