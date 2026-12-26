/**
 * Spotify Web API response models, as the Personal tier gets them (called Development Mode until
 * December 2026). Parsing is lenient: every field has a default, so removed or missing fields never
 * break a response. The output shapes mirror the DTOs in src/lib/ipc.ts (snake_case, except
 * PlayerState).
 */

export type Json = unknown;
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown, d = ""): string => (typeof v === "string" ? v : d);
const optStr = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const optNum = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const bool = (v: unknown): boolean => v === true;
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export interface Image { url: string; width: number | null; height: number | null }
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
export interface PlaylistItem { added_at: string | null; item: unknown }
export interface Playlist {
  id: string;
  name: string;
  uri: string;
  description: string | null;
  images: Image[];
  owner: UserRef;
  /** Another one after every change to the playlist. */
  snapshot_id: string | null;
  items: Paging<PlaylistItem> | null;
}
export interface Artist { id: string; name: string; uri: string; images: Image[]; genres: string[] }
export interface AlbumSummary {
  id: string;
  name: string;
  uri: string;
  images: Image[];
  artists: ArtistRef[];
  release_date: string | null;
  album_type: string | null;
  total_tracks: number;
}
export interface Album extends AlbumSummary {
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
  playlists: Paging<PlaylistSummary> | null;
}
export interface Device { id: string | null; name: string; type: string; is_active: boolean; volume_percent: number | null }
export interface Queue { currently_playing: Track | null; queue: Track[] }
export interface CurrentPlayback {
  device: Device;
  is_playing: boolean;
  progress_ms: number;
  shuffle_state: boolean;
  repeat_state: string;
  item: unknown;
  /** What it plays from: an album, playlist, artist or Liked Songs; null for a plain list of songs. */
  context: string | null;
}
export type RepeatMode = "off" | "context" | "track";
export interface PlayerState {
  trackUri: string | null;
  title: string | null;
  artists: { name: string; uri: string }[];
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
  device: string | null;
  /** What it plays from: the URI of an album, playlist or artist, or `LIKED`; null when that isn't known. */
  contextUri: string | null;
}

/** Liked Songs as something to play from. Spotify reports it with the user's id in it, and accepts it only that way. */
export const LIKED = "spotify:collection:tracks";
export const likedOf = (userId: string): string => `spotify:user:${userId}:collection`;
/** A context as Spotify reports it → one the interface can compare; null for plain lists and anything unknown. */
export function contextUri(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  if (/^spotify:(user:[^:]+:)?collection(:tracks)?$/.test(raw)) return LIKED;
  const m = /^spotify:(?:user:[^:]+:)?(album|playlist|artist):([0-9A-Za-z]+)$/.exec(raw);
  return m && `spotify:${m[1]}:${m[2]}`;
}

export const image = (v: unknown): Image => {
  const o = obj(v);
  return { url: str(o.url), width: optNum(o.width), height: optNum(o.height) };
};
const images = (v: unknown) => arr(v).map(image);
export const artistRef = (v: unknown): ArtistRef => {
  const o = obj(v);
  return { id: optStr(o.id), name: str(o.name), uri: optStr(o.uri) };
};
export const albumRef = (v: unknown): AlbumRef => {
  const o = obj(v);
  return { id: optStr(o.id), name: str(o.name), uri: optStr(o.uri), images: images(o.images) };
};
export const track = (v: unknown): Track => {
  const o = obj(v);
  return {
    id: optStr(o.id),
    name: str(o.name),
    uri: str(o.uri),
    duration_ms: num(o.duration_ms),
    explicit: bool(o.explicit),
    artists: arr(o.artists).map(artistRef),
    album: o.album == null ? null : albumRef(o.album),
    is_playable: typeof o.is_playable === "boolean" ? o.is_playable : null,
    is_local: bool(o.is_local),
  };
};
export const isEpisode = (uri: string | null | undefined): boolean => uri?.startsWith("spotify:episode:") ?? false;

/** A podcast episode as a song: the podcast stands where artist and album do, without a link (there is no page for it). */
const episode = (v: unknown): Track => {
  const o = obj(v);
  const show = obj(o.show);
  const name = str(show.name);
  const covers = images(o.images);
  return {
    ...track(v),
    artists: name ? [{ id: null, name, uri: null }] : [],
    album: { id: null, name, uri: null, images: covers.length ? covers : images(show.images) },
  };
};
/** A song or podcast episode; null for anything else. */
export const trackFromValue = (v: unknown): Track | null => {
  const { type } = obj(v);
  return type === "track" ? track(v) : type === "episode" ? episode(v) : null;
};

export function paging<T>(v: unknown, f: (x: unknown) => T): Paging<T> {
  const o = obj(v);
  return { items: arr(o.items).map(f), total: num(o.total), offset: num(o.offset), limit: num(o.limit), next: optStr(o.next) };
}
/** Like `paging`, dropping items for which `f` returns null (null entries). */
function compact<T>(v: unknown, f: (x: unknown) => T | null): Paging<T> {
  const p = paging(v, f);
  return { ...p, items: p.items.filter((x): x is T => x !== null) };
}

export const userRef = (v: unknown): UserRef => {
  const o = obj(v);
  return { id: str(o.id), display_name: optStr(o.display_name), uri: optStr(o.uri) };
};
export const userProfile = (v: unknown): UserProfile => {
  const o = obj(v);
  return { id: str(o.id), display_name: optStr(o.display_name), images: images(o.images) };
};
export const playlistSummary = (v: unknown): PlaylistSummary => {
  const o = obj(v);
  // Called `tracks` before the February 2026 API change.
  const items = o.items ?? o.tracks;
  return {
    id: str(o.id),
    name: str(o.name),
    uri: str(o.uri),
    images: images(o.images),
    owner: userRef(o.owner),
    description: optStr(o.description),
    items: items == null ? null : { total: num(obj(items).total) },
  };
};
export const playlistItem = (v: unknown): PlaylistItem => {
  const o = obj(v);
  return { added_at: optStr(o.added_at), item: o.item ?? o.track ?? null };
};
/** The item as a track; null for removed items. */
export const playlistItemTrack = (p: PlaylistItem, position: number): PlaylistTrack | null => {
  const t = trackFromValue(p.item);
  return t && { ...t, added_at: p.added_at, position };
};
export const playlist = (v: unknown): Playlist => {
  const o = obj(v);
  const items = o.items ?? o.tracks;
  return {
    id: str(o.id),
    name: str(o.name),
    uri: str(o.uri),
    description: optStr(o.description),
    images: images(o.images),
    owner: userRef(o.owner),
    snapshot_id: optStr(o.snapshot_id),
    items: items == null ? null : paging(items, playlistItem),
  };
};
export const artist = (v: unknown): Artist => {
  const o = obj(v);
  return { id: str(o.id), name: str(o.name), uri: str(o.uri), images: images(o.images), genres: arr(o.genres).filter((g): g is string => typeof g === "string") };
};
export const albumSummary = (v: unknown): AlbumSummary => {
  const o = obj(v);
  return {
    id: str(o.id),
    name: str(o.name),
    uri: str(o.uri),
    images: images(o.images),
    artists: arr(o.artists).map(artistRef),
    release_date: optStr(o.release_date),
    album_type: optStr(o.album_type),
    total_tracks: num(o.total_tracks),
  };
};
export const album = (v: unknown): Album => {
  const o = obj(v);
  return {
    ...albumSummary(v),
    tracks: o.tracks == null ? null : paging(o.tracks, track),
    copyrights: arr(o.copyrights).map((c) => ({ text: str(obj(c).text), type: str(obj(c).type) })),
  };
};
export const albumToRef = (a: Album): AlbumRef => ({ id: a.id, name: a.name, uri: a.uri, images: a.images });
export const savedTrack = (v: unknown): SavedTrack => ({ added_at: str(obj(v).added_at), track: track(obj(v).track) });
export const savedAlbum = (v: unknown): SavedAlbum => ({ added_at: str(obj(v).added_at), album: albumSummary(obj(v).album) });
export const playHistory = (v: unknown): PlayHistory => ({ track: track(obj(v).track), played_at: str(obj(v).played_at) });
export const device = (v: unknown): Device => {
  const o = obj(v);
  return { id: optStr(o.id), name: str(o.name), type: str(o.type), is_active: bool(o.is_active), volume_percent: optNum(o.volume_percent) };
};
export const followedArtists = (v: unknown): FollowedArtists => {
  const a = obj(obj(v).artists);
  return { items: arr(a.items).map(artist), total: num(a.total), next_after: optStr(obj(a.cursors).after) };
};
export const searchResults = (v: unknown): SearchResults => {
  const o = obj(v);
  const nonNull = <T>(f: (x: unknown) => T) => (x: unknown): T | null => (x == null ? null : f(x));
  return {
    tracks: o.tracks == null ? null : compact(o.tracks, trackFromValue),
    artists: o.artists == null ? null : compact(o.artists, nonNull(artist)),
    albums: o.albums == null ? null : compact(o.albums, nonNull(albumSummary)),
    playlists: o.playlists == null ? null : compact(o.playlists, nonNull(playlistSummary)),
  };
};
export const queue = (v: unknown): Queue => {
  const o = obj(v);
  return {
    currently_playing: trackFromValue(o.currently_playing),
    queue: arr(o.queue).map(trackFromValue).filter((t): t is Track => t !== null),
  };
};
export const currentPlayback = (v: unknown): CurrentPlayback => {
  const o = obj(v);
  return {
    device: device(o.device),
    is_playing: bool(o.is_playing),
    progress_ms: num(o.progress_ms),
    shuffle_state: bool(o.shuffle_state),
    repeat_state: str(o.repeat_state),
    item: o.item ?? null,
    context: optStr(obj(o.context).uri),
  };
};

/** Maps another device's playback to the UI's player state. */
export function toPlayerState(cp: CurrentPlayback, nowMs: number): PlayerState {
  const t = trackFromValue(cp.item);
  const a = t?.album ?? null;
  let cover: Image | null = null;
  for (const i of a?.images ?? []) if (!cover || (i.width ?? 0) >= (cover.width ?? 0)) cover = i;
  const vol = Math.min(cp.device.volume_percent ?? 0, 100);
  return {
    trackUri: t?.uri ?? null,
    title: t?.name ?? null,
    artists: (t?.artists ?? []).map((x) => ({ name: x.name, uri: x.uri ?? "" })),
    album: a?.name ?? null,
    albumUri: a?.uri ?? null,
    coverUrl: cover?.url ?? null,
    playing: cp.is_playing,
    positionMs: cp.progress_ms,
    durationMs: t?.duration_ms ?? 0,
    volume: Math.floor((vol * 65535) / 100),
    shuffle: cp.shuffle_state,
    repeat: cp.repeat_state === "context" ? "context" : cp.repeat_state === "track" ? "track" : "off",
    updatedAtMs: nowMs,
    device: cp.device.name,
    contextUri: contextUri(cp.context),
  };
}
