import { api, type Artist, type PlaylistSummary, type SavedAlbum, type UserProfile } from "./ipc";
import { likes } from "./likes.svelte";
import type { LibraryFilter } from "./collections";
import { loadLibraryPrefs, recentContextUris, saveLibraryPrefs, type LibraryPrefs } from "./librarySort";

/** Data shared by the sidebar, home and top bar. */
class LibraryStore {
  me = $state<UserProfile | null>(null);
  playlists = $state<PlaylistSummary[]>([]);
  albums = $state<SavedAlbum[]>([]);
  artists = $state<Artist[]>([]);
  likedTotal = $state<number | null>(null);
  /** Chip selected in the library list (shared by the sidebar and the narrow-window library page). */
  filter = $state<LibraryFilter>(null);
  /** Albums/artists played recently, newest first (drives the "Recents" sort). */
  recent = $state<string[]>([]);
  /** Sort and view chosen in the library's "Recents" menu (kept across restarts). */
  prefs = $state<LibraryPrefs>(loadLibraryPrefs());
  /** Text typed in "Search in Your Library". */
  query = $state("");
  loading = $state(false);
  error = $state<string | null>(null);

  async load(): Promise<void> {
    this.loading = true;
    this.error = null;
    try {
      this.me = await api.me();
      const all: PlaylistSummary[] = [];
      let offset = 0;
      for (;;) {
        const page = await api.myPlaylists(offset);
        all.push(...page.items);
        if (!page.next || page.items.length === 0) break;
        offset += page.items.length;
      }
      this.playlists = all;
    } catch (e) {
      this.error = String(e);
    } finally {
      this.loading = false;
    }
    // The rest of the library fills in behind the playlists; a failure there only hides that part.
    this.#loadAlbums().catch(() => {});
    this.#loadArtists().catch(() => {});
    api.savedTracks(0).then((p) => { this.likedTotal = p.total; }).catch(() => {});
    api.recentlyPlayed().then((h) => { this.recent = recentContextUris(h); }).catch(() => {});
  }

  async #loadAlbums(): Promise<void> {
    const all: SavedAlbum[] = [];
    let offset = 0;
    for (;;) {
      const page = await api.savedAlbums(offset);
      all.push(...page.items);
      if (!page.next || page.items.length === 0) break;
      offset += page.items.length;
    }
    likes.mark(all.map((s) => s.album.uri), true);
    this.albums = all;
  }

  async #loadArtists(): Promise<void> {
    const all: Artist[] = [];
    let after: string | undefined;
    for (;;) {
      const page = await api.followedArtists(after);
      all.push(...page.items);
      if (!page.next_after || page.items.length === 0) break;
      after = page.next_after;
    }
    likes.mark(all.map((a) => a.uri), true);
    this.artists = all;
  }

  setPrefs(p: Partial<LibraryPrefs>): void {
    this.prefs = { ...this.prefs, ...p };
    saveLibraryPrefs(this.prefs);
  }

  /** Keep the sidebar in step after saving/removing from an album or artist page. */
  albumSaved(album: SavedAlbum["album"], saved: boolean): void {
    this.albums = saved
      ? [{ added_at: new Date().toISOString(), album }, ...this.albums.filter((s) => s.album.uri !== album.uri)]
      : this.albums.filter((s) => s.album.uri !== album.uri);
  }
  artistFollowed(artist: Artist, followed: boolean): void {
    this.artists = followed
      ? [artist, ...this.artists.filter((a) => a.uri !== artist.uri)]
      : this.artists.filter((a) => a.uri !== artist.uri);
  }
  songLiked(saved: boolean): void {
    if (this.likedTotal !== null) this.likedTotal = Math.max(0, this.likedTotal + (saved ? 1 : -1));
  }
}

export const library = new LibraryStore();
