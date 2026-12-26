// Dev-only UI preview: `npm run dev`, then open http://127.0.0.1:1420/preview.html
// Fakes the main process with made-up data so the UI can be worked on without a Spotify account.
// Query flags: ?onboarding (first-run screens), ?offline (calls that need the optional artist and
// playlist details sign-in fail, as before it's done), ?empty (a brand-new account with an empty library), ?slow (1.5 s latency), ?fast (hardly any, for the page tests),
// ?engine=starting|error (player engine not ready), ?reconnect (library token predates the player),
// ?saved=1 (keeps answers between reloads like the app; another number changes the playlists), ?moveFails (songs in the queue can't be moved), ?pageFails=100 (that page of Liked Songs fails once), ?copies (a playlist with a song twice), ?editFails (songs can't be removed or moved), ?noUpdate (already on the latest version), ?updateFails (the install step fails).
import { installMockTransport } from "../lib/transport";
import type {
  Album, EngineStatus, Settings, AlbumSummary, Artist, Device, Paging, PlayerState, PlayHistory, PlaylistSummary, PlaylistTrack, SavedAlbum, SavedTrack, SearchType, Track,
} from "../lib/ipc";

import { saved as store } from "../lib/saved";
import { LIKED } from "../../core/models";

const params = new URLSearchParams(location.search);
if (!params.has("saved")) store.off();
/** Every command the interface sent, for looking at from the console. */
const calls: { cmd: string; args: unknown }[] = ((window as unknown as { previewCalls: { cmd: string; args: unknown }[] }).previewCalls = []);
const onboarding = params.has("onboarding");
const offline = params.has("offline");
const emptyAccount = params.has("empty");
const latency = params.has("slow") ? 1500 : params.has("fast") ? 8 : 120;
let needsReconnect = params.has("reconnect");
let loggedOut = false;
let opensLinks = false;
/** `?link=spotify:…`: the app was started by opening that link. */
let givenLink = params.get("link");
let failingPage = params.has("pageFails") ? Number(params.get("pageFails")) : null;
const engineStatus: EngineStatus = ({
  starting: { state: "starting" },
  error: { state: "error", message: "The player stopped. Restarting…" },
} as Record<string, EngineStatus>)[params.get("engine") ?? ""] ?? { state: "ready" };
let settings: Settings = {
  client_id: "0123456789abcdef0123456789abcdef", disk_cache_mb: 150,
  close_to_tray: true, volume: 40000, device_name: null,
};

let autostart = false;

const art = (hue: number) =>
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},70%,60%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360},60%,25%)"/></linearGradient></defs><rect width="300" height="300" fill="url(#g)"/></svg>`,
  );
/** Artist "photo": soft radial gradient with a head-and-shoulders silhouette. */
const portrait = (hue: number) =>
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640"><defs><radialGradient id="g" cx="0.35" cy="0.3" r="0.9"><stop offset="0" stop-color="hsl(${hue},55%,62%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360},45%,18%)"/></radialGradient></defs><rect width="640" height="640" fill="url(#g)"/><circle cx="320" cy="270" r="110" fill="hsla(${hue},30%,12%,0.55)"/><ellipse cx="320" cy="620" rx="230" ry="190" fill="hsla(${hue},30%,12%,0.55)"/></svg>`,
  );
const cover = (hue: number) => [{ url: art(hue), width: 300, height: 300 }];

// ---- Catalog ----
const artistDefs: [string, number, string[]][] = [
  ["Marlow Fen", 200, ["dream pop", "shoegaze"]],
  ["Ivo Lark", 20, ["indie folk"]],
  ["The Quiet Harbours", 170, ["post-rock"]],
  ["Sela Morrow", 320, ["art pop"]],
  ["Juno Vale", 270, ["synthwave"]],
  ["Brass Lantern Club", 40, ["nu jazz"]],
  ["Okra Moon", 100, ["neo soul"]],
  ["Tessaly", 0, ["electronic"]],
];
const artists: Artist[] = artistDefs.map(([name, hue, genres], i) => ({
  id: `ar${i}`, name, uri: `spotify:artist:ar${i}`, genres,
  images: [{ url: portrait(hue), width: 640, height: 640 }, { url: portrait(hue), width: 160, height: 160 }],
}));

const songWords = [
  "Harbor Lights at 4am", "Salt on the Antenna", "Slow Weather", "Paper Boats", "Undertow Choir", "Gull Static",
  "Coastline Hymn", "Night Ferry", "Low Tide", "Lantern Season", "Drift", "Grey Pier", "Orchard Radio", "Cold Brass",
  "Velvet Engine", "Moth Parade", "Second Sun", "Kite String", "Glass Garden", "Neon Rain", "Hollow Bells", "Copper Sky",
  "Tin Roof Waltz", "Afterglow Street", "Polaroid Summer", "Northbound", "Static Heart", "Juniper", "Fever Window",
  "Silver Thread", "Parking Lot Prayer", "Long Way Down", "Small Hours", "Cassette Ghosts", "Blue Hour", "Wildfire Slow",
  "Riverbed", "Arcade Light", "Midnight Laundromat", "Soft Machine", "Overpass", "Honey and Rust", "Fog Lamp", "Ferris",
  "Satellite Sigh", "Pale Fire", "Seaglass", "Winter Bus", "Tangerine Dusk", "Low Orbit",
];
const albumDefs: [string, number, "album" | "single" | "compilation", string, number, number][] = [
  // name, artist index, type, release date, tracks, hue
  ["Low Tide Radio", 0, "album", "2026-03-13", 10, 200],
  ["Gull Static", 0, "single", "2025-11-07", 5, 230],
  ["Paper Boats", 0, "single", "2026-09-19", 1, 185],
  ["Kite String Almanac", 1, "album", "2024-05-02", 9, 25],
  ["Orchard Radio", 1, "single", "2026-07-11", 2, 60],
  ["Undertow", 2, "album", "2023-10-20", 7, 165],
  ["Glass Garden", 3, "album", "2026-01-30", 11, 320],
  ["Neon Rain", 4, "album", "2025-04-18", 8, 280],
  ["Second Sun", 4, "single", "2026-10-03", 4, 300],
  ["Cold Brass", 5, "album", "2022-02-25", 8, 40],
  ["Honey and Rust", 6, "album", "2026-06-06", 9, 90],
  ["Satellite Sigh", 7, "album", "2025-08-15", 10, 5],
  ["Late Night Selections, Vol. 2", 5, "compilation", "2024-12-01", 12, 140],
];
let songIndex = 0;
const albums: Album[] = albumDefs.map(([name, ai, type, date, count, hue], i) => {
  const id = `al${i}`;
  const ref = { id, name, uri: `spotify:album:${id}`, images: cover(hue) };
  const a = artists[ai];
  const items: Track[] = Array.from({ length: count }, () => {
    const k = songIndex++;
    const feat = k % 7 === 3 ? [artists[(ai + 3) % artists.length]] : [];
    return {
      id: `t${k}`, name: count === 1 ? name : songWords[k % songWords.length], uri: `spotify:track:t${k}`,
      duration_ms: 142_000 + ((k * 37_000) % 160_000), explicit: k % 9 === 2,
      artists: [a, ...feat].map((x) => ({ id: x.id, name: x.name, uri: x.uri })),
      album: ref, is_playable: true, is_local: false,
    };
  });
  return {
    ...ref, artists: [{ id: a.id, name: a.name, uri: a.uri }], release_date: date, album_type: type, total_tracks: count,
    tracks: { items, total: count, offset: 0, limit: 50, next: null },
    copyrights: [{ text: `${date.slice(0, 4)} Tidewater Records`, type: "C" }, { text: `${date.slice(0, 4)} ${a.name} under licence to Tidewater Records`, type: "P" }],
  };
});
const summary = ({ tracks: _t, copyrights: _c, ...rest }: Album): AlbumSummary => rest;
const allTracks = albums.flatMap((a) => a.tracks!.items);
const trackByUri = new Map(allTracks.map((t) => [t.uri, t]));
const tracksOf = (uris: unknown) => (uris as string[]).map((u) => trackByUri.get(u)).filter((t): t is Track => !!t);

const playlistNames = ["Night drive", "Focus, no vocals", "Sunday kitchen", "Gym", "Rainy windows", "Old favourites", "Road trip 2026", "Chill evening"];
const playlists: PlaylistSummary[] = emptyAccount ? [] : playlistNames.map((name, i) => ({
  id: `pl${i}`, name, uri: `spotify:playlist:pl${i}`, description: i === 0 ? "Late roads and slow synths" : "",
  images: cover(i * 45),
  // pl5 is followed, not owned: the Web API gives no `items` for it and the backend falls back to the metadata service.
  owner: i === 5 ? { id: "nora", display_name: "Nora Quill", uri: "spotify:user:nora" } : { id: "me", display_name: "Alex Rivera", uri: "spotify:user:me" },
  items: i === 5 ? null : { total: 14 + i * 3 },
}));
const day = 86_400_000;
// With ?saved the data must be the same after a reload.
const clock = params.has("saved") ? Math.floor(Date.now() / day) * day : Date.now();
const contents = playlists.map((_, i) => Array.from({ length: 14 + i * 3 }, (_, n) => ({
  ...allTracks[(i * 11 + n * 3) % allTracks.length], added_at: new Date(clock - ((n * 7) % 23) * day * 1.5).toISOString(),
})));
// `?copies`: "Night drive" has its first song twice.
if (params.has("copies")) contents[0].splice(5, 0, contents[0][0]);
// "Chill evening" ends with a podcast episode; `?episode` plays it.
const episode: Track = {
  id: "ep0", name: "Tape loops and other repairs", uri: "spotify:episode:ep0", duration_ms: 2_712_000, explicit: false,
  artists: [{ id: null, name: "The Quiet Room", uri: null }], album: { id: null, name: "The Quiet Room", uri: null, images: cover(75) },
  is_playable: true, is_local: false,
};
trackByUri.set(episode.uri, episode);
if (contents[7]) {
  contents[7].push({ ...episode, added_at: new Date(clock - 3 * day).toISOString() });
  playlists[7].items = { total: contents[7].length };
}
/** Playlists taken out of the library; they can still be opened. */
const removed = new Set<string>();
const versions = new Map<string, number>();
const playlistAt = (id: string) => Math.max(0, playlists.findIndex((p) => p.id === id));
const playlistTracks = (i: number): PlaylistTrack[] => (contents[i] ?? []).map((t, position) => ({ ...t, position }));
/** Something in it changed: it gets a new version, as at Spotify. */
function changed(id: string): string {
  versions.set(id, (versions.get(id) ?? 0) + 1);
  const p = playlists[playlistAt(id)];
  if (p.items) p.items = { total: contents[playlistAt(id)].length };
  return snapshot(id);
}
const snapshot = (id: string) => `s${params.get("saved")}-${versions.get(id) ?? 0}`;

const likedPool = allTracks.filter((_, i) => i % 3 !== 1);
// `?liked=3000` makes Liked Songs that long, for checking long lists (scrolling, numbering, loading more).
const likedCount = Math.max(0, Math.floor(Number(params.get("liked")))) || likedPool.length + 45;
const liked: SavedTrack[] = emptyAccount ? [] : Array.from({ length: likedCount }, (_, i) => ({
  added_at: new Date(clock - i * day * 0.6 - 3_600_000).toISOString(), track: likedPool[i % likedPool.length],
}));
// Liked list repeats songs past the catalog size; give the repeats their own URIs so the list is realistic.
liked.forEach((s, i) => {
  const round = Math.floor(i / likedPool.length);
  if (round > 0) trackByUri.set((s.track = { ...s.track, id: `${s.track.id}${"x".repeat(round)}`, uri: `${s.track.uri}${"x".repeat(round)}` }).uri, s.track);
});
const savedAlbums: SavedAlbum[] = emptyAccount ? [] : [0, 6, 3, 10, 7].map((i, n) => ({ added_at: new Date(clock - n * 9 * day).toISOString(), album: summary(albums[i]) }));
const followed = emptyAccount ? [] : [artists[0], artists[3], artists[1], artists[6]];
const saved = new Set<string>([...liked.map((s) => s.track.uri), ...savedAlbums.map((s) => s.album.uri), ...followed.map((a) => a.uri)]);

let devices: Device[] = [
  { id: "dev-self", name: "LightSound", type: "Computer", is_active: true, volume_percent: 61 },
  { id: "dev-kitchen", name: "Kitchen speaker", type: "Speaker", is_active: false, volume_percent: 40 },
  { id: "dev-phone", name: "Pixel 9", type: "Smartphone", is_active: false, volume_percent: 80 },
];

// ---- Player ----
let context: Track[] = albums[0].tracks!.items;
const userQueue: Track[] = [];
const toState = (t: Track): Partial<PlayerState> => ({
  trackUri: t.uri, title: t.name, artists: t.artists.map((a) => ({ name: a.name, uri: a.uri ?? "" })),
  album: t.album?.name ?? null, albumUri: t.album?.uri ?? null, coverUrl: t.album?.images[0]?.url ?? null,
  durationMs: t.duration_ms, positionMs: 0,
});
let state: PlayerState = {
  ...(toState(params.has("episode") ? episode : context[0]) as PlayerState),
  playing: true, positionMs: 74_000, volume: 40000, shuffle: true, repeat: "context", updatedAtMs: Date.now(),
  device: new URLSearchParams(location.search).has("remote") ? "Pixel 7" : null, contextUri: albums[0].uri,
};
function update(patch: Partial<PlayerState>) {
  state = { ...state, ...patch, updatedAtMs: Date.now() };
  emit("player-state", state);
}
function playList(list: Track[], startUri: string | null, contextUri: string | null) {
  context = list;
  update({ ...toState(list.find((t) => t.uri === startUri) ?? list[0]), playing: true, contextUri });
}
function step(dir: 1 | -1) {
  if (dir === 1 && userQueue.length) return update({ ...toState(userQueue.shift()!), playing: true });
  const i = context.findIndex((t) => t.uri === state.trackUri);
  update({ ...toState(context[(i + dir + context.length) % context.length]), playing: true });
}
function upNext(): Track[] {
  const i = context.findIndex((t) => t.uri === state.trackUri);
  return [...userQueue, ...context.slice(i + 1), ...context.slice(0, Math.max(0, i))].slice(0, 20);
}

// ---- Helpers ----
const page = <T>(all: T[], offset: number, limit: number): Paging<T> => ({
  items: all.slice(offset, offset + limit), total: all.length, offset, limit,
  next: offset + limit < all.length ? `mock://next?offset=${offset + limit}` : null,
});
const has = (s: string, q: string) => s.toLowerCase().includes(q.toLowerCase());
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Args = Record<string, unknown>;

async function handle(cmd: string, args: Args): Promise<unknown> {
  // Jitter makes out-of-order responses (search typed fast) happen in the preview too.
  if (!cmd.startsWith("plugin:")) await sleep(latency * (0.5 + Math.random()));
  const id = args.id as string;
  const offset = (args.offset as number) ?? 0;
  switch (cmd) {
    case "auth_status": {
      const done = !onboarding && !loggedOut;
      return { hasClientId: done, streaming: done, streamingSaved: done, needsReconnect: done && needsReconnect, library: done, keepsSignIn: !params.has("noKeyring") };
    }
    case "connect_playback": await sleep(1000); return null;
    case "connect_library": await sleep(2000); needsReconnect = false; return null;
    case "engine_status": return engineStatus;
    case "get_settings": return settings;
    case "autostart": return autostart;
    case "set_autostart": return (autostart = Boolean(args.on));
    case "report": return "LightSound preview\nNo errors since the start.";
    case "log_error": return;
    case "lyrics": {
      // Made-up demo lines; every third song has none, every fifth only unsynced text.
      const n = allTracks.findIndex((t) => t.uri === args.uri);
      if (n % 3 === 2) return null;
      const words = ["Morning light on the window", "Coffee going cold again", "Every street I walk is humming", "Something I can't name", "", "Turn it up and let it carry", "All the way across town", "Hold the note a little longer", "Before it all comes down"];
      const lines = Array.from({ length: 36 }, (_, i) => words[i % words.length]);
      if (n % 5 === 4) return { synced: null, plain: lines.join("\n"), instrumental: false };
      const stamp = (ms: number) => `[${String(Math.floor(ms / 60000)).padStart(2, "0")}:${((ms % 60000) / 1000).toFixed(2).padStart(5, "0")}]`;
      return { synced: lines.map((l, i) => stamp(4000 + i * 3500) + l).join("\n"), plain: lines.join("\n"), instrumental: false };
    }
    case "update_settings":
      settings = {
        ...settings,
        close_to_tray: (args.closeToTray as boolean | null) ?? settings.close_to_tray,
        disk_cache_mb: (args.diskCacheMb as number | null) ?? settings.disk_cache_mb,
      };
      return settings;
    case "rename_device": {
      const name = String(args.name ?? "").trim();
      if (name.length > 64) throw "Keep the device name to 64 characters or fewer.";
      settings = { ...settings, device_name: name || null };
      devices = devices.map((d) => (d.id === "dev-self" ? { ...d, name: name || "LightSound" } : d));
      return settings;
    }
    case "take_link": { const l = givenLink; givenLink = null; return l; }
    case "opens_links": return opensLinks;
    case "open_links_here": return (opensLinks = true);
    case "restart_app": location.reload(); return null;
    case "log_out": loggedOut = true; return null;
    case "me": return { id: "me", display_name: "Alex Rivera", images: [] };
    case "my_playlists": return page(playlists.filter((p) => !removed.has(p.uri)), offset, 50);
    case "playlist": {
      const i = playlists.findIndex((p) => p.id === id);
      const p = playlists[Math.max(0, i)];
      return { ...p, snapshot_id: snapshot(p.id), items: p.items ? { ...page(playlistTracks(i), 0, 100) } : null };
    }
    case "playlist_tracks": {
      const i = Math.max(0, playlists.findIndex((p) => p.id === id));
      if (i === 5 && offline) throw "Playback is not connected yet.";
      const answer = page(playlistTracks(i), offset, 100);
      // `?gone`: Spotify has nothing about the third entry (a removed song, a podcast it doesn't offer).
      return params.has("gone") ? { ...answer, items: answer.items.filter((t) => t.position !== 2) } : answer;
    }
    case "search": {
      const q = String(args.q).trim();
      const types = args.types as SearchType[];
      if (!q) return { tracks: null, artists: null, albums: null, playlists: null };
      return {
        tracks: types.includes("track") ? page(allTracks.filter((t) => has(t.name, q) || t.artists.some((a) => has(a.name, q)) || has(t.album?.name ?? "", q)), offset, 10) : null,
        artists: types.includes("artist") ? page(artists.filter((a) => has(a.name, q) || a.genres.some((g) => has(g, q))), offset, 10) : null,
        albums: types.includes("album") ? page(albums.filter((a) => has(a.name, q) || a.artists.some((x) => has(x.name, q))).map(summary), offset, 10) : null,
        playlists: types.includes("playlist") ? page(playlists.filter((p) => has(p.name, q) || has(p.description ?? "", q)), offset, 10) : null,
      };
    }
    case "saved_tracks":
      if (offset > 0 && offset === failingPage) { failingPage = null; throw "Couldn't reach Spotify. Check your internet connection."; }
      return page(liked.filter((s) => saved.has(s.track.uri)), offset, (args.limit as number) ?? 50);
    case "saved_albums": return page(savedAlbums.filter((s) => saved.has(s.album.uri)), offset, (args.limit as number) ?? 50);
    case "followed_artists": return { items: followed, total: followed.length, next_after: null };
    case "album": return albums.find((a) => a.id === id) ?? albums[0];
    case "album_tracks": return page((albums.find((a) => a.id === id) ?? albums[0]).tracks!.items, offset, 50);
    case "artist": return artists.find((a) => a.id === id) ?? artists[0];
    case "artist_albums": {
      const groups = String(args.groups).split(",");
      return page(albums.filter((a) => a.artists[0].id === id && groups.includes(a.album_type ?? "")).map(summary), offset, 20);
    }
    case "artist_top_tracks": {
      if (offline) throw "Playback is not connected yet.";
      return allTracks.filter((t) => t.artists[0].id === id).sort((a, b) => (a.id! > b.id! ? -1 : 1)).slice(0, 10);
    }
    case "track_plays": {
      if (offline) throw "Playback is not connected yet.";
      return (args.uris as string[]).map((u) => { const n = Number(/t(\d+)/.exec(u.split(":")[2])?.[1] ?? 0); return n % 11 === 7 ? null : 1_204 + ((n * 7_919_317) % 890_000_000); });
    }
    case "artist_listeners":
      if (offline) throw "Playback is not connected yet.";
      return 46_769_492 - Number(id.slice(2)) * 5_381_207;
    case "recently_played": return emptyAccount ? [] : [0, 6, 6, 10, 3, 0, 7, 11, 5, 9, 1].map((ai, n): PlayHistory => ({
      track: albums[ai].tracks!.items[n % albums[ai].tracks!.items.length], played_at: new Date(clock - n * 3_600_000).toISOString(),
    })).filter((h) => !args.after || Date.parse(h.played_at) > Number(args.after));
    case "top_artists": return emptyAccount ? [] : [0, 3, 6, 1, 4, 7, 5].map((i) => artists[i]);
    case "top_tracks": return emptyAccount ? [] : [0, 13, 40, 22, 5, 61, 30, 70, 2, 51].map((i) => allTracks[i]);
    case "queue": return { currently_playing: trackByUri.get(state.trackUri ?? "") ?? null, queue: upNext() };
    case "add_to_queue": { const t = trackByUri.get(args.uri as string); if (t) userQueue.push(t); return null; }
    case "shuffle_queue": {
      const next = upNext().map((t) => ({ t, k: Math.random() })).sort((a, b) => a.k - b.k).map((x) => x.t);
      userQueue.length = 0;
      context = [trackByUri.get(state.trackUri ?? "")!, ...next];
      return next;
    }
    case "move_in_queue": {
      const next = upNext();
      if (params.has("moveFails") || next.some((t, i) => t.uri !== (args.shown as string[])[i])) throw "The queue just changed. Try again.";
      for (const [from, to] of args.moves as [number, number][]) next.splice(to, 0, ...next.splice(from, 1));
      userQueue.length = 0;
      context = [trackByUri.get(state.trackUri ?? "")!, ...next];
      return null;
    }
    case "devices": return devices;
    case "transfer_playback": devices = devices.map((d) => ({ ...d, is_active: d.id === args.deviceId })); return null;
    case "library_contains": return (args.uris as string[]).map((u) => saved.has(u));
    case "create_playlist": {
      const pl: PlaylistSummary = { id: `new${playlists.length}`, name: args.name as string, uri: `spotify:playlist:new${playlists.length}`,
        description: "", images: [], owner: { id: "me", display_name: "Alex Rivera", uri: "spotify:user:me" }, items: { total: 0 } };
      playlists.unshift(pl);
      contents.unshift([]);
      return pl;
    }
    case "add_to_playlist": {
      const pl = String(args.playlistId);
      contents[playlistAt(pl)].push(...tracksOf(args.uris).map((t) => ({ ...t, added_at: new Date().toISOString() })));
      return changed(pl);
    }
    case "edit_playlist": Object.assign(playlists[playlistAt(id)], { name: args.name, description: args.description }); changed(id); return null;
    case "remove_from_playlist": {
      if (params.has("editFails")) throw "Couldn't reach Spotify. Check your internet connection.";
      const i = playlistAt(id);
      contents[i] = contents[i].filter((t) => !(args.uris as string[]).includes(t.uri));
      return changed(id);
    }
    case "move_in_playlist": {
      if (params.has("editFails")) throw "Couldn't reach Spotify. Check your internet connection.";
      const songs = contents[playlistAt(id)];
      songs.splice(args.to as number, 0, ...songs.splice(args.from as number, 1));
      return changed(id);
    }
    // Real ids are 22 characters long: any of those is the fourth song.
    case "track": return allTracks.find((t) => t.id === id) ?? allTracks[3];
    case "save_to_library": (args.uris as string[]).forEach((u) => { saved.add(u); removed.delete(u); }); return null;
    case "remove_from_library": (args.uris as string[]).forEach((u) => { saved.delete(u); removed.add(u); }); return null;
    case "play_tracks": playList(tracksOf(args.uris), args.startUri as string | null, args.from as string | null); return null;
    case "play_liked": playList(liked.filter((s) => saved.has(s.track.uri)).map((s) => s.track), args.startUri as string | null, LIKED); return null;
    case "play_context": {
      const ctx = String(args.contextUri);
      const list = ctx.startsWith("spotify:album:") ? albums.find((a) => a.uri === ctx)?.tracks!.items
        : ctx.startsWith("spotify:playlist:") ? playlistTracks(Math.max(0, playlists.findIndex((p) => p.uri === ctx)))
        : allTracks.filter((t) => t.artists[0].uri === ctx);
      playList(list?.length ? list : allTracks, args.trackUri as string | null, ctx);
      return null;
    }
    case "toggle_play": update({ playing: !state.playing, positionMs: state.positionMs + (state.playing ? Date.now() - state.updatedAtMs : 0) }); return null;
    case "next": step(1); return null;
    case "prev": step(-1); return null;
    case "seek": update({ positionMs: args.positionMs as number }); return null;
    case "set_volume": update({ volume: args.volume as number }); return null;
    case "set_shuffle": update({ shuffle: args.on as boolean }); return null;
    case "set_repeat": update({ repeat: args.mode as PlayerState["repeat"] }); return null;
    case "player_state": return { ...state, updatedAtMs: Date.now() };
    case "check_update": return { current: "0.1.0", latest: params.has("noUpdate") ? "0.1.0" : "0.2.0", available: !params.has("noUpdate"), notes: "In-app updates.",
      pageUrl: "https://github.com/Krkr8/LightSound/releases", kind: "rpm", canInstall: true };
    case "install_update": {
      const total = 18_000_000;
      for (let d = 0; d <= total; d += total / 20) { emit("update-progress", { stage: "downloading", downloaded: d, total }); await sleep(120); }
      emit("update-progress", { stage: "installing", downloaded: 0, total: 0 });
      await sleep(1500);
      if (params.has("updateFails")) throw "The update was cancelled.";
      emit("update-progress", { stage: "restarting", downloaded: 0, total: 0 });
      await sleep(800);
      location.reload();
      return null;
    }
    default: return null;
  }
}

/** How long no request has been waiting for its answer, in milliseconds. The page tests start once the app has what it asked for. */
let waiting = 0;
let quietSince = performance.now();
Object.assign(window, { previewQuiet: () => (waiting ? 0 : performance.now() - quietSince) });

const { emit } = installMockTransport((cmd, args) => {
  calls.push({ cmd, args });
  waiting++;
  return handle(cmd, args as Args).finally(() => { waiting--; quietSince = performance.now(); });
});

await import("../main");

// Hooks for tools/measure (DevTools-driven layout comparison).
const { router } = await import("../lib/router.svelte");
const { ui } = await import("../lib/ui.svelte");
Object.assign(window, { __lsNav: (r: Parameters<typeof router.go>[0]) => router.go(r), __lsUi: ui });
