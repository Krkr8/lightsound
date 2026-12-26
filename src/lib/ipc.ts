import { invoke, listen } from "./transport";
import { saved } from "./saved";

// ---- DTOs mirroring backend (PlayerState is camelCase; Web API models keep Spotify's snake_case) ----
export type RepeatMode = "off" | "context" | "track";
export interface ArtistInfo { name: string; uri: string }
export interface PlayerState {
  trackUri: string | null;
  title: string | null;
  artists: ArtistInfo[];
  album: string | null;
  albumUri: string | null;
  coverUrl: string | null;
  playing: boolean;
  positionMs: number;
  durationMs: number;
  volume: number;
  shuffle: boolean;
  repeat: RepeatMode;
  updatedAtMs: number;
  /** Name of another Spotify Connect device that is playing; null when it's this computer. */
  device: string | null;
  /** What it plays from: an album, playlist or artist URI, or `LIKED` (core/models.ts); null when that isn't known. */
  contextUri: string | null;
}
export interface Image { url: string; width?: number | null; height?: number | null }
export interface ArtistRef { id: string | null; name: string; uri: string | null }
export interface AlbumRef { id: string | null; name: string; uri: string | null; images: Image[] }
export interface Track {
  id: string | null;
  name: string;
  uri: string;
  duration_ms: number;
  explicit: boolean;
  artists: ArtistRef[];
  album: AlbumRef | null;
  is_playable: boolean | null;
  is_local: boolean;
}
/** A song in a playlist, with when it was put there (null where Spotify doesn't say). */
/** `position`: its place in the playlist, counting entries that can't be shown (removed songs). */
export type PlaylistTrack = Track & { added_at: string | null; position: number };
export interface Paging<T> { items: T[]; total: number; offset: number; limit: number; next: string | null }
export interface UserRef { id: string; display_name: string | null; uri: string | null }
export interface UserProfile { id: string; display_name: string | null; images: Image[] }
export interface PlaylistSummary {
  id: string;
  name: string;
  uri: string;
  images: Image[];
  owner: UserRef;
  description: string | null;
  items: { total: number } | null;
}
export interface Playlist {
  id: string;
  name: string;
  uri: string;
  description: string | null;
  images: Image[];
  owner: UserRef;
  /** Another one after every change to the playlist. */
  snapshot_id: string | null;
  items: Paging<unknown> | null;
}
// ---- Milestone 2 contract (backend: backend/src/webapi/models.rs + commands.rs) ----
export interface Artist { id: string; name: string; uri: string; images: Image[]; genres: string[] }
export interface AlbumSummary {
  id: string;
  name: string;
  uri: string;
  images: Image[];
  artists: ArtistRef[];
  release_date: string | null;
  /** "album" | "single" | "compilation" */
  album_type: string | null;
  total_tracks: number;
}
export interface Album extends AlbumSummary {
  /** First page of tracks; every track's `album` is filled in by the backend. */
  tracks: Paging<Track> | null;
  copyrights: { text: string; type: string }[];
}
export interface SavedTrack { added_at: string; track: Track }
export interface SavedAlbum { added_at: string; album: AlbumSummary }
export interface FollowedArtists { items: Artist[]; total: number; next_after: string | null }
export interface PlayHistory { track: Track; played_at: string }
export interface SearchResults {
  tracks: Paging<Track> | null;
  artists: Paging<Artist> | null;
  albums: Paging<AlbumSummary> | null;
  /** Backend drops null playlist entries Spotify sometimes returns. */
  playlists: Paging<PlaylistSummary> | null;
}
export type SearchType = "track" | "artist" | "album" | "playlist";
export interface Device { id: string | null; name: string; type: string; is_active: boolean; volume_percent: number | null }
export interface Queue { currently_playing: Track | null; queue: Track[] }

export interface Settings {
  client_id: string | null;
  disk_cache_mb: number;
  close_to_tray: boolean;
  volume: number;
  /** Name in Spotify Connect; null = the default ("LightSound", or "LightSound on <host>"). */
  device_name: string | null;
}
export interface AuthStatus {
  hasClientId: boolean;
  streaming: boolean;
  streamingSaved: boolean;
  /** Library token predates the player engine (no "streaming" permission): reconnect once. */
  needsReconnect: boolean;
  library: boolean;
  /** False when this computer can't store the sign-in, so it is gone after closing the app. */
  keepsSignIn: boolean;
}

// ---- Milestone 3 contract ----
/** Status of the Spotify player in this window (event "engine-status", command engine_status). */
export type EngineStatus =
  | { state: "starting" }
  | { state: "ready" }
  | { state: "error"; message: string };

// ---- In-app updates (backend/src/updater.rs) ----
export type InstallKind = "rpm" | "deb" | "appimage" | "nsis" | "msi";
export interface UpdateInfo {
  current: string;
  latest: string;
  available: boolean;
  notes: string | null;
  /** GitHub release page, for installing by hand. */
  pageUrl: string;
  /** How this copy was installed; null for development builds. */
  kind: InstallKind | null;
  /** A matching installer exists, so the app can update itself. */
  canInstall: boolean;
}
export interface UpdateProgress { stage: "downloading" | "installing" | "restarting"; downloaded: number; total: number }

export type Lyrics = { synced: string | null; plain: string | null; instrumental: boolean };

/** How often something was started from here; a queue read before the last one shows other songs. */
export const playRequests = { count: 0 };
const play = (cmd: string, args: Record<string, unknown>) => {
  playRequests.count++;
  return invoke<void>(cmd, args);
};

export const api = {
  getSettings: () => invoke<Settings>("get_settings"),
  /** Lyrics from LRCLIB; null when it has none for this song. */
  lyrics: (q: { uri: string; artist: string; title: string; album: string; durationMs: number }) =>
    invoke<Lyrics | null>("lyrics", { ...q, durationMs: Math.round(q.durationMs) }),
  saveClientId: (clientId: string) => invoke<void>("save_client_id", { clientId }),
  authStatus: () => invoke<AuthStatus>("auth_status"),
  connectPlayback: () => invoke<void>("connect_playback"),
  /** May sign in another account, so nothing kept from the last one stays. */
  connectLibrary: () => saved.clear().then(() => invoke<void>("connect_library")),
  cancelLogin: () => invoke<void>("cancel_login"),
  me: () => invoke<UserProfile>("me"),
  myPlaylists: (offset = 0) => invoke<Paging<PlaylistSummary>>("my_playlists", { offset }),
  playlist: (id: string) => invoke<Playlist>("playlist", { id }),
  playlistTracks: (id: string, offset = 0) => invoke<Paging<PlaylistTrack>>("playlist_tracks", { id, offset }),
  playContext: (contextUri: string, trackUri?: string) =>
    play("play_context", { contextUri, trackUri: trackUri ?? null }),
  autostart: () => invoke<boolean | null>("autostart"),
  setAutostart: (on: boolean) => invoke<boolean | null>("set_autostart", { on }),
  report: () => invoke<string>("report"),
  logError: (message: string) => invoke<void>("log_error", { message }),
  togglePlay: () => invoke<void>("toggle_play"),
  next: () => invoke<void>("next"),
  prev: () => invoke<void>("prev"),
  seek: (positionMs: number) => invoke<void>("seek", { positionMs: Math.round(positionMs) }),
  setVolume: (volume: number) => invoke<void>("set_volume", { volume: Math.round(volume) }),
  setShuffle: (on: boolean) => invoke<void>("set_shuffle", { on }),
  setRepeat: (mode: RepeatMode) => invoke<void>("set_repeat", { mode }),
  playerState: () => invoke<PlayerState>("player_state"),

  // ---- Milestone 2 ----
  /** Spotify caps search pages at 10 items. */
  search: (q: string, types: SearchType[], offset = 0) => invoke<SearchResults>("search", { q, types, offset }),
  savedTracks: (offset = 0, limit = 50) => invoke<Paging<SavedTrack>>("saved_tracks", { offset, limit }),
  savedAlbums: (offset = 0, limit = 50) => invoke<Paging<SavedAlbum>>("saved_albums", { offset, limit }),
  followedArtists: (after?: string) => invoke<FollowedArtists>("followed_artists", { after: after ?? null }),
  album: (id: string) => invoke<Album>("album", { id }),
  albumTracks: (id: string, offset = 0) => invoke<Paging<Track>>("album_tracks", { id, offset }),
  artist: (id: string) => invoke<Artist>("artist", { id }),
  /** groups: comma list of album,single,compilation,appears_on */
  artistAlbums: (id: string, groups: string, offset = 0) =>
    invoke<Paging<AlbumSummary>>("artist_albums", { id, groups, offset }),
  /** From Spotify's metadata service (the Web API endpoint was removed). Needs the optional details sign-in. */
  artistTopTracks: (id: string) => invoke<Track[]>("artist_top_tracks", { id }),
  /** Total plays per track URI, in the same order; null where Spotify shows none. Needs the optional details sign-in. */
  trackPlays: (uris: string[]) => invoke<(number | null)[]>("track_plays", { uris }),
  /** An artist's exact monthly listeners; null if Spotify doesn't show them. Needs the optional details sign-in. */
  artistListeners: (id: string) => invoke<number | null>("artist_listeners", { id }),
  /** The last 50 songs played, newest first; `after` (ms epoch): only the ones played since. */
  recentlyPlayed: (after?: number) => invoke<PlayHistory[]>("recently_played", { after: after ?? null }),
  topArtists: () => invoke<Artist[]>("top_artists"),
  topTracks: () => invoke<Track[]>("top_tracks"),
  queue: (opts?: { automatic?: boolean }) => invoke<Queue>("queue", { automatic: opts?.automatic ?? false }),
  /** Puts the upcoming songs in random order; returns the first of them, or null if the queue must be read again. */
  shuffleQueue: () => invoke<Track[] | null>("shuffle_queue"),
  /** Moves songs in the queue; `shown` is the queue as the first move saw it. */
  moveInQueue: (shown: string[], moves: [from: number, to: number][]) => invoke<void>("move_in_queue", { shown, moves }),
  addToQueue: (uri: string) => invoke<void>("add_to_queue", { uri }),
  devices: () => invoke<Device[]>("devices"),
  transferPlayback: (deviceId: string, play: boolean) => invoke<void>("transfer_playback", { deviceId, play }),
  /** Any mix of track/album/artist/playlist URIs; result is in the same order. */
  libraryContains: (uris: string[], opts?: { automatic?: boolean }) =>
    invoke<boolean[]>("library_contains", { uris, automatic: opts?.automatic ?? false }),
  saveToLibrary: (uris: string[]) => invoke<void>("save_to_library", { uris }),
  createPlaylist: (name: string) => invoke<PlaylistSummary>("create_playlist", { name }),
  addToPlaylist: (playlistId: string, uris: string[]) => invoke<void>("add_to_playlist", { playlistId, uris }),
  /** An empty description clears it. */
  editPlaylist: (id: string, name: string, description: string) => invoke<void>("edit_playlist", { id, name, description }),
  /** Takes out every copy of these songs. Both answer with the playlist's new version. */
  removeFromPlaylist: (id: string, uris: string[], snapshotId: string | null) =>
    invoke<string | null>("remove_from_playlist", { id, uris, snapshotId }),
  moveInPlaylist: (id: string, from: number, to: number, snapshotId: string | null) =>
    invoke<string | null>("move_in_playlist", { id, from, to, snapshotId }),
  track: (id: string) => invoke<Track>("track", { id }),
  removeFromLibrary: (uris: string[]) => invoke<void>("remove_from_library", { uris }),
  /** Plays a list of track URIs, starting at `startUri`. `from`: the URI of the page that shows them. */
  playTracks: (uris: string[], startUri?: string, from?: string) =>
    play("play_tracks", { uris, startUri: startUri ?? null, from: from ?? null }),
  /** Plays all of Liked Songs; `uris` are the ones known here, in case Spotify wants a list. */
  playLiked: (userId: string | undefined, uris: string[], startUri?: string) =>
    play("play_liked", { userId: userId ?? null, uris, startUri: startUri ?? null }),

  // ---- Milestone 3 ----
  /** null until the player has registered with Spotify. */
  engineStatus: () => invoke<EngineStatus | null>("engine_status"),
  updateSettings: (patch: { closeToTray?: boolean; diskCacheMb?: number }) =>
    invoke<Settings>("update_settings", { closeToTray: patch.closeToTray ?? null, diskCacheMb: patch.diskCacheMb ?? null }),
  /** The Spotify link the app was opened with, once. */
  takeLink: () => invoke<string | null>("take_link"),
  /** Whether the desktop opens Spotify links here; null where that can't be chosen. */
  opensLinks: () => invoke<boolean | null>("opens_links"),
  openLinksHere: () => invoke<boolean | null>("open_links_here"),
  restartApp: () => invoke<void>("restart_app"),
  /** Renames this computer in Spotify Connect ("" = default). The player is recreated under the new name. */
  renameDevice: (name: string) => invoke<Settings>("rename_device", { name }),
  /** The Spotify player in this window has registered as a Connect device. */
  engineReady: (deviceId: string) => invoke<void>("engine_ready", { deviceId }),
  /** Every SDK state change goes to the main process, which decides whether the bar shows it. */
  reportState: (state: PlayerState) => invoke<void>("report_state", { state }),
  engineGone: () => invoke<void>("engine_gone"),
  /** Fresh Web API access token for the player SDK. */
  accessToken: () => invoke<string>("access_token"),
  /** Forgets all logins on this computer; the app returns to setup. */
  logOut: () => saved.clear().then(() => invoke<void>("log_out")),

  // ---- Updates ----
  /** Asks GitHub for the latest release. */
  checkUpdate: () => invoke<UpdateInfo>("check_update"),
  /** Downloads, verifies and installs the release from the last check, then restarts the app. */
  installUpdate: () => invoke<void>("install_update"),
};

/** A transport command for the player in this window (from the main process). */
export interface EngineCommand { op: "toggle" | "next" | "prev" | "seek" | "volume"; value?: number }

export const events = {
  onEngineCommand: (cb: (c: EngineCommand) => void): Promise<() => void> => listen<EngineCommand>("engine-command", cb),
  onDeviceRenamed: (cb: (name: string) => void): Promise<() => void> =>
    listen<{ name: string }>("device-renamed", (p) => cb(p.name)),
  /** A Spotify link was opened while the app runs: `takeLink` has it. */
  onLink: (cb: () => void) => listen<null>("open-link", cb),
  /** Spotify is limiting requests until `until` (ms epoch). */
  onRateLimited: (cb: (until: number) => void): Promise<() => void> =>
    listen<{ until: number }>("rate-limited", (p) => cb(p.until)),
  onPlayerState: (cb: (s: PlayerState) => void): Promise<() => void> =>
    listen<PlayerState>("player-state", cb),
  onAuthRevoked: (cb: () => void): Promise<() => void> => listen("auth-revoked", () => cb()),
  onStartupDone: (cb: () => void): Promise<() => void> => listen("startup-done", () => cb()),
  onPlayerConnected: (cb: () => void): Promise<() => void> => listen("player-connected", () => cb()),
  onPlayerDisconnected: (cb: () => void): Promise<() => void> => listen("player-disconnected", () => cb()),
  onUpdateProgress: (cb: (p: UpdateProgress) => void): Promise<() => void> =>
    listen<UpdateProgress>("update-progress", cb),
  onEngineStatus: (cb: (s: EngineStatus) => void): Promise<() => void> =>
    listen<EngineStatus>("engine-status", cb),
};
