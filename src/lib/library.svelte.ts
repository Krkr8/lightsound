import { SvelteMap } from "svelte/reactivity";
import { api, type Artist, type PlaylistSummary, type SavedAlbum, type UserProfile } from "./ipc";
import { home } from "./home.svelte";
import { likes } from "./likes.svelte";
import { allPages, type LibraryFilter } from "./collections";
import { loadLibraryPrefs, recentContextUris, saveLibraryPrefs, type LibraryPrefs } from "./librarySort";
import { DAY, kept, listMark, saved, savedFirst } from "./saved";

/** How long a look at Liked Songs' newest song answers for the next one. */
const MARK_FRESH_MS = 60_000;
/** The app can stay open for days: after this long, coming back to it reads the library again. */
export const LIBRARY_FRESH_MS = 30 * 60_000;

interface KeptAlbums { mark: string; albums: SavedAlbum[] }
const albumsMark = (total: number, first: SavedAlbum | undefined) => listMark(total, first && { added_at: first.added_at, uri: first.album.uri });

/** Data shared by the sidebar, home and top bar. The lists are only ever replaced, so they are not tracked deeply. */
export class LibraryStore {
  me = $state.raw<UserProfile | null>(null);
  playlists = $state.raw<PlaylistSummary[]>([]);
  albums = $state.raw<SavedAlbum[]>([]);
  artists = $state.raw<Artist[]>([]);
  likedTotal = $state<number | null>(null);
  /** Chip selected in the library list (shared by the sidebar and the narrow-window library page). */
  filter = $state<LibraryFilter>(null);
  /** Albums/artists played recently, newest first (drives the "Recents" sort). */
  recent = $state.raw<string[]>([]);
  /** Sort and view chosen in the library's "Recents" menu (kept across restarts). */
  prefs = $state<LibraryPrefs>(loadLibraryPrefs());
  /** Text typed in "Search in Your Library". */
  query = $state("");
  loading = $state(false);
  error = $state<string | null>(null);
  #liked: { at: number; mark: Promise<string> } | null = null;
  #loadedAt: number | null = null;

  /** The window is in view again: picks up what changed elsewhere, if the last look is a while ago. */
  freshen(): void {
    if (this.#loadedAt === null || this.loading || Date.now() - this.#loadedAt < LIBRARY_FRESH_MS) return;
    void this.load();
    home.load();
  }

  async load(): Promise<void> {
    this.#loadedAt = Date.now();
    this.loading = true;
    this.error = null;
    // Everything loads at once. A failure in one of these only hides that part.
    this.#loadAlbums().catch(() => {});
    savedFirst("artists", () => this.#allArtists(), (all) => {
      const uris = new Set(all.map((a) => a.uri));
      likes.forget(this.artists.map((a) => a.uri).filter((u) => !uris.has(u)));
      likes.mark([...uris], true);
      this.artists = all;
    }).catch(() => {});
    this.likedMark().then((mark) => likes.trust(mark)).catch(() => {});
    home.recentlyPlayed().then((h) => { this.recent = recentContextUris(h); }).catch(() => {});
    try {
      await Promise.all([
        kept("me", DAY, () => api.me()).then((me) => { this.me = me; }),
        savedFirst("playlists", () => allPages((offset) => api.myPlaylists(offset)), (all) => { this.playlists = all; }),
      ]);
    } catch (e) {
      this.error = String(e);
    } finally {
      this.loading = false;
    }
  }

  async #loadAlbums(): Promise<void> {
    const era = saved.begin();
    const show = (all: SavedAlbum[]) => {
      likes.mark(all.map((s) => s.album.uri), true);
      this.albums = all;
    };
    const old = (await saved.get<KeptAlbums>("albums"))?.value;
    if (old) {
      show(old.albums);
      const newest = await api.savedAlbums(0, 1);
      if (albumsMark(newest.total, newest.items[0]) === old.mark) return;
    }
    const all = await allPages((offset) => api.savedAlbums(offset));
    const uris = new Set(all.map((s) => s.album.uri));
    likes.forget((old?.albums ?? []).map((s) => s.album.uri).filter((u) => !uris.has(u)));
    show(all);
    void saved.put("albums", { mark: albumsMark(all.length, all[0]), albums: all } satisfies KeptAlbums, era);
  }

  async #allArtists(): Promise<Artist[]> {
    const all: Artist[] = [];
    let after: string | undefined;
    for (;;) {
      const page = await api.followedArtists(after);
      all.push(...page.items);
      if (!page.next_after || page.items.length === 0) break;
      after = page.next_after;
    }
    return all;
  }

  /** Changes whenever Liked Songs does (see listMark). Also brings `likedTotal` up to date. */
  likedMark(): Promise<string> {
    if (this.#liked && Date.now() - this.#liked.at < MARK_FRESH_MS) return this.#liked.mark;
    const mark = api.savedTracks(0, 1).then((p) => {
      if (this.#liked === mine) this.likedTotal = p.total;
      return listMark(p.total, p.items[0] && { added_at: p.items[0].added_at, uri: p.items[0].track.uri });
    });
    const mine = { at: Date.now(), mark };
    this.#liked = mine;
    mark.catch(() => { if (this.#liked === mine) this.#liked = null; });
    return mark;
  }

  setPrefs(p: Partial<LibraryPrefs>): void {
    this.prefs = { ...this.prefs, ...p };
    saveLibraryPrefs(this.prefs);
  }

  /** Keep the sidebar in step after saving/removing from an album or artist page. */
  albumSaved(album: SavedAlbum["album"], isSaved: boolean): void {
    this.albums = isSaved
      ? [{ added_at: new Date().toISOString(), album }, ...this.albums.filter((s) => s.album.uri !== album.uri)]
      : this.albums.filter((s) => s.album.uri !== album.uri);
  }
  artistFollowed(artist: Artist, followed: boolean): void {
    this.artists = followed
      ? [artist, ...this.artists.filter((a) => a.uri !== artist.uri)]
      : this.artists.filter((a) => a.uri !== artist.uri);
  }
  songLiked(isSaved: boolean, count = 1): void {
    this.#liked = null;
    likes.distrust();
    if (this.likedTotal !== null) this.likedTotal = Math.max(0, this.likedTotal + (isSaved ? count : -count));
  }
  playlistSaved(playlist: PlaylistSummary, isSaved: boolean): void {
    this.playlists = isSaved
      ? [playlist, ...this.playlists.filter((p) => p.id !== playlist.id)]
      : this.playlists.filter((p) => p.id !== playlist.id);
  }
  /** Names and descriptions changed here, until the page has them from Spotify. */
  readonly edits = new SvelteMap<string, { name: string; description: string }>();
  playlistEdited({ id, name, description }: { id: string; name: string; description: string }): void {
    this.edits.set(id, { name, description });
    this.playlists = this.playlists.map((p) => (p.id === id ? { ...p, name, description } : p));
  }
}

export const library = new LibraryStore();
