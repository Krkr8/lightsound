import type { SignInOptions } from "./auth";
import { DISK_CACHE_MB, cleanDeviceName, type SettingsStore } from "./settings";
import { METADATA_CLIENT_ID, METADATA_SCOPES, SCOPES, missingSdkScopes } from "./auth";
import { ApiError, playBody, volumePercent, type WebApi } from "./webapi";
import { playlistSource, type MetadataClient } from "./metadata/client";
import { LIKED, contextUri, isEpisode, likedOf, playlistItemTrack, type Paging, type PlayerState, type Track } from "./models";
import { around } from "./playList";
import type { LastSong } from "./lastSong";
import { report, type ErrorLog } from "./report";
import { positionNow, withListContext, type Runtime } from "./runtime";
import { ConnectError, QueueChanged, mixed, moved, type ConnectClient, type ConnectSong, type Move } from "./connect";
import { QUEUE_WINDOW, addedInFront, isSong, listInOrder, mix, sampleList, shuffled, songUris, stillWaiting } from "./shuffleQueue";
import type { Token, TokenKind } from "./types";
import type { LyricsClient } from "./lyrics";
import type { Updater } from "./updater";
import { APP_NAME, chooseTarget, validateClientId } from "./target";

export type { Runtime };

/** Tracks one browser sign-in at a time so `cancel_login` can stop it. */
export class LoginGate {
  private current: AbortController | null = null;
  begin(): AbortSignal {
    this.current?.abort();
    this.current = new AbortController();
    return this.current.signal;
  }
  cancel(): void {
    this.current?.abort();
    this.current = null;
  }
}

export interface Ctx {
  emit(event: string, payload: unknown): void;
  settings: Pick<SettingsStore, "get" | "update">;
  api: WebApi;
  auth: { accessToken(kind: TokenKind, force?: boolean): Promise<string> };
  tokens: {
    load(kind: TokenKind): Token | null;
    save(kind: TokenKind, t: Token): void;
    clear(kind?: TokenKind): void;
    /** Whether they are still there after a restart; yes when left out. */
    kept?(): boolean;
  };
  runtime: Runtime;
  lyrics: Pick<LyricsClient, "get">;
  /** Spotify's metadata service, for data the Web API no longer serves (needs the metadata sign-in). */
  meta: Pick<MetadataClient, "artistTopTracks" | "playlistTracks" | "hasPlaylist" | "songs" | "trackPlays" | "monthlyListeners" | "forget">;
  /** Spotify Connect's queue command (needs the metadata sign-in too). */
  connect: Pick<ConnectClient, "reorder" | "close">;
  /** Wakes the poller early after a command aimed at another device. */
  poke(): void;
  /** A command is on its way to another device; call the result when it is done (that also pokes). `newSong`: it should change the song. */
  sending(newSong?: boolean): () => void;
  /** Polls every 5 s for a minute (Devices panel opened, playback transferred). */
  burst(): void;
  /** Tells the poller whether this computer is playing. */
  setLocalPlaying(v: boolean): void;
  /** Browser sign-in; main supplies how to open the browser. */
  /** `kind` says which entry the token is for (Windows stores it in Rust as part of sign-in). */
  signIn(o: Pick<SignInOptions, "clientId" | "scopes" | "redirectPath" | "cancel"> & { kind: TokenKind }): Promise<Token>;
  login: LoginGate;
  updater: Pick<Updater, "check" | "install">;
  /** What to go on with after the next start. */
  last?: Pick<LastSong, "keep" | "clear">;
  /** `spotify:` links of the desktop (the installed Linux app only). */
  links?: {
    /** The link the app was started with, or was given since; each once. */
    take(): string | null;
    /** Whether the desktop opens such links here. */
    ours(): Promise<boolean>;
    makeOurs(): Promise<void>;
  };
  /** Starting with the computer (the installed Linux app only). */
  autostart?: { on(): boolean; set(on: boolean): void };
  /** For bug reports: the errors so far, and lines about the app and the system. */
  log?: Pick<ErrorLog, "add" | "lines">;
  about?: () => string[];
  /**
   * Restarts the whole app. A rename needs it: a second SDK player in the same page (or a page
   * reload) registers under the new name but never becomes playable; a fresh start does. Logging
   * out restarts too, so nothing of one account is left for the next.
   */
  restart(): void;
}

export type Command = (args: Record<string, unknown>, ctx: Ctx) => Promise<unknown>;
type Args = Record<string, unknown>;

const STARTING = "The player is still starting. Try again in a moment.";
const NOT_CONNECTED = "Playback is not connected yet.";
/** Pages read from the metadata service, as in 0.x. */
const META_PAGE = 100;

function requireMetadata(ctx: Ctx): void {
  if (!ctx.tokens.load("metadata")) throw new Error(NOT_CONNECTED);
}
const bad = (what: string) => new Error(`Invalid ${what}.`);

function str(a: Args, k: string): string {
  if (typeof a[k] !== "string") throw bad(k);
  return a[k] as string;
}
function optStr(a: Args, k: string): string | null {
  const v = a[k];
  if (v == null) return null;
  if (typeof v !== "string") throw bad(k);
  return v;
}
function num(a: Args, k: string, dflt?: number): number {
  const v = a[k];
  if (v === undefined && dflt !== undefined) return dflt;
  if (typeof v !== "number" || !Number.isFinite(v)) throw bad(k);
  return v;
}
function strs(a: Args, k: string): string[] {
  const v = a[k];
  if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) throw bad(k);
  return v as string[];
}
/** Background callers (heart checks, queue refresh) mark themselves automatic so the budget counts them. */
function auto(a: Args): { automatic: boolean } {
  return { automatic: a.automatic === true };
}
function bool(a: Args, k: string): boolean {
  if (typeof a[k] !== "boolean") throw bad(k);
  return a[k] as boolean;
}

/** Where this command goes: the SDK player here (device id) or whichever device is active (null). */
function target(ctx: Ctx) {
  const t = chooseTarget(ctx.runtime.remoteActive, ctx.runtime.engineDeviceId);
  if (t.kind === "not-ready") throw new Error(STARTING);
  if (t.kind === "active") return { local: false as const, device: null };
  return { local: true as const, device: t.deviceId };
}

/** Shows what a command will change before Spotify confirms it. Returns how to take it back. */
function showChange(ctx: Ctx, local: boolean, change: Partial<PlayerState>): () => void {
  const rt = ctx.runtime;
  const before = rt.lastState;
  if (!before) return () => {};
  const apply = (s: PlayerState, c: Partial<PlayerState>): PlayerState =>
    ({ ...s, positionMs: positionNow(s), updatedAtMs: Date.now(), ...c });
  const show = (c: Partial<PlayerState>) => {
    rt.lastState = apply(rt.lastState!, c);
    if (local && rt.localState) rt.localState = apply(rt.localState, c);
    ctx.emit("player-state", rt.lastState);
    return rt.lastState;
  };
  const shown = show(change);
  return () => {
    if (rt.lastState !== shown) return; // something newer is on screen
    show(Object.fromEntries(Object.keys(change).map((k) => [k, before[k as keyof PlayerState]])));
  };
}

/** The last playback command of each app (tests make several), while it is on its way. */
const last = new WeakMap<Runtime, Promise<unknown>>();
/** A command that takes longer than this no longer holds back the next one. */
const IN_ORDER_MS = 3_000;

/**
 * Sends playback commands one after another. Sent together, a slow "play" can arrive after the
 * "pause" pressed later, and the music keeps playing.
 */
async function inOrder(rt: Runtime, request: () => Promise<void>): Promise<void> {
  const before = last.get(rt);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const mine = before
    ? Promise.race([before.catch(() => {}), new Promise((r) => { timer = setTimeout(r, IN_ORDER_MS); })]).then(() => { clearTimeout(timer); return request(); })
    : request();
  last.set(rt, mine);
  try {
    await mine;
  } finally {
    if (last.get(rt) === mine) last.delete(rt);
  }
}

/**
 * Sends a Web API playback command and shows `change` right away. Another device's real state is
 * read once it has accepted the command.
 */
async function send(ctx: Ctx, t: ReturnType<typeof target>, request: () => Promise<void>, change?: Partial<PlayerState>): Promise<void> {
  const done = t.local ? () => {} : ctx.sending(!change);
  const undo = change ? showChange(ctx, t.local, change) : () => {};
  try {
    await inOrder(ctx.runtime, request);
  } catch (e) {
    undo();
    throw e;
  } finally {
    done();
  }
}

/**
 * The song from last time, which the player here hasn't loaded: Play starts it where it was, from what it
 * played from. "Next" has to start it too, as only Spotify knows what comes next.
 */
async function resume(ctx: Ctx, t: ReturnType<typeof target>, op: "toggle" | "next" | "prev" | "seek", to = 0): Promise<void> {
  const rt = ctx.runtime;
  const s = rt.localState;
  if (!s?.trackUri) return;
  if (op === "seek") {
    showChange(ctx, true, { positionMs: to });
    ctx.last?.keep();
    return;
  }
  const uri = s.trackUri;
  const at = op === "toggle" ? s.positionMs : 0;
  rt.resume = false;
  try {
    await send(ctx, t, async () => {
      const inList = rt.list?.includes(uri) ? rt.list : null;
      const from = inList ? null : s.contextUri === LIKED ? likedOf((await ctx.api.me()).id) : s.contextUri;
      try {
        await ctx.api.playOn(t.device, playBody(from, inList ?? [uri], uri, at));
      } catch (e) {
        // Gone from the playlist since, say: the song alone still plays.
        if (!from || !(e instanceof ApiError && e.kind === "http")) throw e;
        await ctx.api.playOn(t.device, playBody(null, [uri], uri, at));
      }
      if (s.shuffle) await ctx.api.shuffleOn(t.device, true);
      if (s.repeat !== "off") await ctx.api.repeatOn(t.device, s.repeat);
      if (op === "next") await ctx.api.nextOn(t.device);
    }, { playing: true, positionMs: at });
  } catch (e) {
    if (!rt.localState?.playing) rt.resume = true;
    throw e;
  }
}

const seekTarget = (a: Args): number => Math.max(0, num(a, "positionMs"));

/** Transport control: this computer's player gets an `engine-command`, anything else the Web API. */
function control(
  op: "toggle" | "next" | "prev" | "seek",
  remote: (ctx: Ctx, a: Args) => () => Promise<void>,
  o: { value?: (a: Args) => number; change?: (ctx: Ctx, a: Args) => Partial<PlayerState> } = {},
): Command {
  return async (a, ctx) => {
    const t = target(ctx);
    if (t.local && ctx.runtime.resume) await resume(ctx, t, op, o.value?.(a));
    else if (t.local) ctx.emit("engine-command", o.value ? { op, value: o.value(a) } : { op });
    else await send(ctx, t, remote(ctx, a), o.change?.(ctx, a));
  };
}

async function signInWith(ctx: Ctx, kind: TokenKind, clientId: string, scopes: string[], redirectPath: "/callback" | "/login") {
  const token = await ctx.signIn({ kind, clientId, scopes, redirectPath, cancel: ctx.login.begin() });
  ctx.tokens.save(kind, token);
}

/**
 * More songs from what is playing, for when the queue Spotify shows is full and so may go on.
 * Played in order, only songs after the last queued one count, if the pages read contain it.
 */
async function songsAfter(ctx: Ctx, lastQueued: string): Promise<string[]> {
  const playback = await ctx.api.currentPlayback();
  if (!playback) return [];
  const [, kind, id] = (playback.context ?? "").split(":");
  let songs: string[] = [];
  if (!playback.context) songs = ctx.runtime.list ?? [];
  else if (kind === "album") songs = songUris(await sampleList((offset) => ctx.api.albumTracks(id, offset)));
  else if (kind === "playlist") songs = songUris(await sampleList((offset) => registry.playlist_tracks({ id, offset }, ctx) as Promise<Paging<Track>>));
  else if (playback.context.endsWith(":collection"))
    songs = songUris(await sampleList(async (offset) => {
      const page = await ctx.api.savedTracks(offset);
      return { ...page, items: page.items.map((s) => s.track) };
    }));
  return playback.shuffle_state ? songs : songs.slice(songs.lastIndexOf(lastQueued) + 1);
}

/** 50 is the most Spotify gives at once; 1 is enough to see whether a list changed. */
const pageSize = (a: Args) => Math.min(50, Math.max(1, num(a, "limit", 50)));

class NothingToShuffle extends Error {
  constructor() {
    super("There is nothing to shuffle.");
  }
}

/** Changes the queue with Connect's own command; null when that isn't possible here and now. */
async function viaConnect(ctx: Ctx, change: (next: ConnectSong[]) => ConnectSong[]): Promise<string[] | null> {
  if (!ctx.tokens.load("metadata")) return null;
  try {
    return await ctx.connect.reorder(change);
  } catch (e) {
    if (!(e instanceof ConnectError)) throw e;
    console.warn("could not change the queue through Connect:", e.message);
    return null;
  }
}

/** Songs after the ones the queue shows, if there can be any. Without them the music just ends sooner. */
const moreSongs = async (ctx: Ctx, shown: number, rest: Track[]): Promise<string[]> =>
  shown < QUEUE_WINDOW || rest.length === 0 ? [] : songsAfter(ctx, rest[rest.length - 1].uri).catch(() => []);

/** The way without Connect: starts the playing song again, from where it is, with the songs `list` puts after it. */
async function restart(ctx: Ctx, list: (q: { now: string; added: string[]; rest: Track[] }) => Promise<string[]>): Promise<void> {
  const t = target(ctx);
  const playing = ctx.runtime.lastState?.trackUri ?? null;
  const { currently_playing: now, queue } = await ctx.api.queue();
  if (!now || songUris([now]).length === 0) throw new Error("Nothing is playing.");
  // Spotify plays these first whatever is started; in the list too, they would play twice.
  const added = queue.slice(0, addedInFront(queue, ctx.runtime.added ?? [])).map((s) => s.uri);
  const uris = await list({ now: now.uri, added, rest: queue.slice(added.length).filter((s) => !added.includes(s.uri)) });
  await send(ctx, t, () => {
    const s = ctx.runtime.lastState;
    if ((s?.trackUri ?? null) !== playing) throw new QueueChanged();
    return ctx.api.playOn(t.device, playBody(null, uris, now.uri, s ? positionNow(s) : 0));
  });
  ctx.runtime.list = uris;
  ctx.runtime.listFrom = ctx.runtime.lastState?.contextUri ?? null;
}

const keepsSignIn = (ctx: Ctx): boolean => ctx.tokens.kept?.() ?? true;
const effectiveName = (custom: string | null) => custom ?? APP_NAME;

/** The only commands the interface may invoke. */
export const registry: Record<string, Command> = {
  get_settings: async (_a, ctx) => ctx.settings.get(),
  save_client_id: async (a, ctx) => {
    const r = validateClientId(str(a, "clientId"));
    if (!r.ok) throw new Error(r.error);
    if (r.value !== ctx.settings.get().client_id) ctx.api.newApp();
    ctx.settings.update({ client_id: r.value });
  },
  auth_status: async (_a, ctx) => {
    const web = ctx.tokens.load("webapi");
    const meta = ctx.tokens.load("metadata") !== null;
    return {
      hasClientId: ctx.settings.get().client_id !== null,
      streaming: meta,
      streamingSaved: meta,
      needsReconnect: web !== null && missingSdkScopes(web).length > 0,
      library: web !== null,
      keepsSignIn: keepsSignIn(ctx),
    };
  },
  connect_playback: async (_a, ctx) => {
    if (ctx.tokens.load("metadata")) return;
    await signInWith(ctx, "metadata", METADATA_CLIENT_ID, METADATA_SCOPES, "/login");
    ctx.emit("player-connected", null);
  },
  connect_library: async (_a, ctx) => {
    const clientId = ctx.settings.get().client_id;
    if (!clientId) throw new Error("Add your Client ID first.");
    await signInWith(ctx, "webapi", clientId, SCOPES, "/callback");
  },
  cancel_login: async (_a, ctx) => ctx.login.cancel(),
  log_out: async (_a, ctx) => {
    ctx.tokens.clear();
    ctx.api.forget();
    ctx.meta.forget();
    ctx.connect.close();
    ctx.runtime.engineDeviceId = null;
    ctx.runtime.remoteActive = false;
    ctx.runtime.lastState = null;
    ctx.runtime.localState = null;
    ctx.runtime.resume = false;
    ctx.last?.clear();
    ctx.settings.update({ client_id: null });
    // The page still holds the old account's library and hearts, and a second player in the same
    // page never becomes playable (see `restart`): start afresh.
    ctx.restart();
  },
  update_settings: async (a, ctx) => {
    if (typeof a.closeToTray === "boolean") ctx.settings.update({ close_to_tray: a.closeToTray });
    if (a.diskCacheMb != null) {
      if (!DISK_CACHE_MB.includes(a.diskCacheMb as number)) throw bad("diskCacheMb");
      ctx.settings.update({ disk_cache_mb: a.diskCacheMb as number }); // takes effect at the next start
    }
    return ctx.settings.get();
  },
  /** Whether the app starts with the computer; null where that can't be set here. */
  autostart: async (_a, ctx) => ctx.autostart?.on() ?? null,
  set_autostart: async (a, ctx) => {
    ctx.autostart?.set(bool(a, "on"));
    return ctx.autostart?.on() ?? null;
  },
  /** Text for a bug report. */
  report: async (_a, ctx) => {
    const rt = ctx.runtime;
    const signIns = [ctx.tokens.load("webapi") && "library", ctx.tokens.load("metadata") && "artist and playlist details"].filter(Boolean);
    return report({
      about: ctx.about?.() ?? [],
      player: (rt.engineDeviceId ? "ready" : "not ready") + (rt.remoteActive ? ", another device is active" : ""),
      signIns: (signIns.join(", ") || "no") + (keepsSignIn(ctx) ? "" : " (not stored: no keyring)"),
      perHour: ctx.api.budget.perHour(),
      limits: ctx.api.budget.limits,
      errors: ctx.log?.lines() ?? [],
      now: Date.now(),
    });
  },
  /** An error in the page itself. */
  log_error: async (a, ctx) => ctx.log?.add("page", str(a, "message")),
  restart_app: async (_a, ctx) => ctx.restart(),
  rename_device: async (a, ctx) => {
    const c = cleanDeviceName(str(a, "name"));
    if (!c.ok) throw new Error(c.error);
    if (c.value === ctx.settings.get().device_name) return ctx.settings.get();
    const s = ctx.settings.update({ device_name: c.value });
    ctx.emit("device-renamed", { name: effectiveName(s.device_name) });
    ctx.restart();
    return s;
  },

  // ---- The SDK player in the renderer ----
  engine_ready: async (a, ctx) => {
    const id = str(a, "deviceId");
    if (!id) throw bad("deviceId");
    ctx.runtime.engineDeviceId = id;
    console.log("player engine ready"); // tools/measure-memory.py waits for this line
    ctx.emit("engine-status", { state: "ready" });
  },
  engine_gone: async (_a, ctx) => {
    ctx.runtime.engineDeviceId = null;
  },
  /** The SDK player's state; shown in the bar only while no other device is playing. */
  report_state: async (a, ctx) => {
    let s = a.state as PlayerState | null;
    if (!s || typeof s !== "object" || typeof s.playing !== "boolean" || typeof s.volume !== "number" || typeof s.positionMs !== "number") throw bad("state");
    // The player starts empty; the song from last time stays until another one plays.
    if (!s.trackUri && ctx.runtime.resume && ctx.runtime.localState) s = { ...ctx.runtime.localState, volume: s.volume };
    else ctx.runtime.resume = false;
    s = withListContext(ctx.runtime, { ...s, contextUri: contextUri(s.contextUri) });
    if (s.trackUri !== ctx.runtime.localState?.trackUri) ctx.runtime.added = stillWaiting(ctx.runtime.added, s.trackUri);
    ctx.runtime.localState = s;
    if (!ctx.runtime.resume) ctx.last?.keep();
    ctx.setLocalPlaying(s.playing);
    // This computer started playing while another device owns the bar: check soon who is active.
    if (ctx.runtime.remoteActive && s.playing) ctx.poke();
    if (!ctx.runtime.remoteActive) {
      ctx.runtime.lastState = s;
      ctx.emit("player-state", s);
    }
  },
  engine_status: async (_a, ctx) => (ctx.runtime.engineDeviceId ? { state: "ready" } : null),
  access_token: async (_a, ctx) => ctx.auth.accessToken("webapi"),

  // ---- Playback ----
  player_state: async (_a, ctx): Promise<PlayerState> =>
    ctx.runtime.lastState ?? {
      trackUri: null, title: null, artists: [], album: null, albumUri: null, coverUrl: null, playing: false,
      positionMs: 0, durationMs: 0, volume: 0, shuffle: false, repeat: "off", updatedAtMs: 0, device: null, contextUri: null,
    },
  toggle_play: control("toggle",
    (ctx) => (ctx.runtime.lastState?.playing ? () => ctx.api.pauseOn(null) : () => ctx.api.playOn(null)), // decided now, sent in turn
    { change: (ctx) => ({ playing: !ctx.runtime.lastState?.playing }) },
  ),
  next: control("next", (ctx) => () => ctx.api.nextOn(null)),
  prev: control("prev", (ctx) => () => ctx.api.previousOn(null)),
  seek: control("seek", (ctx, a) => { const to = seekTarget(a); return () => ctx.api.seekOn(null, to); }, { value: seekTarget, change: (_ctx, a) => ({ positionMs: seekTarget(a) }) }),
  set_volume: async (a, ctx) => {
    const volume = Math.min(65535, Math.max(0, Math.round(num(a, "volume"))));
    const t = target(ctx);
    if (!t.local) return send(ctx, t, () => ctx.api.volumeOn(null, volumePercent(volume)), { volume });
    ctx.emit("engine-command", { op: "volume", value: volume });
    showChange(ctx, true, { volume });
    // The saved volume is this computer's: it starts the player with it next time.
    ctx.settings.update({ volume });
  },
  play_context: async (a, ctx) => {
    const t = target(ctx);
    const body = playBody(str(a, "contextUri"), [], optStr(a, "trackUri"));
    await send(ctx, t, () => ctx.api.playOn(t.device, body));
    ctx.runtime.list = null;
  },
  /** A list of songs; one too long for a request is cut around the first song. `from`: the page they are shown on. */
  play_tracks: async (a, ctx) => {
    const all = strs(a, "uris");
    if (all.length === 0) throw new Error("Nothing to play.");
    const start = optStr(a, "startUri");
    const uris = around(all, start, ctx.runtime.lastState?.shuffle ?? false);
    const t = target(ctx);
    await send(ctx, t, () => ctx.api.playOn(t.device, playBody(null, uris, start)));
    ctx.runtime.list = uris;
    ctx.runtime.listFrom = contextUri(a.from);
  },
  /**
   * Liked Songs as a whole. Spotify plays the collection but doesn't document it, so if it refuses, the
   * songs known here (`uris`) go out as a list.
   */
  play_liked: async (a, ctx) => {
    const start = optStr(a, "startUri");
    const user = optStr(a, "userId");
    const t = target(ctx);
    if (user) {
      try {
        await send(ctx, t, () => ctx.api.playOn(t.device, playBody(likedOf(user), [], start)));
        ctx.runtime.list = null;
        return;
      } catch (e) {
        if (!(e instanceof ApiError && e.kind === "http")) throw e;
        console.warn("could not play Liked Songs as a whole:", e.message);
      }
    }
    await registry.play_tracks({ uris: a.uris, startUri: start, from: LIKED }, ctx);
  },
  /**
   * Puts the upcoming songs in random order; the song that is playing carries on. Returns the first
   * songs of the new order, or null when the queue has to be read again to know them.
   */
  shuffle_queue: async (_a, ctx) => {
    let first: Promise<Track[] | null> = Promise.resolve(null);
    const order = await viaConnect(ctx, (next) => {
      const out = mixed(next, (songs) => shuffled(songs));
      if (out.every((t, i) => t === next[i])) throw new NothingToShuffle();
      // Looked up while the new order is on its way.
      const window = out.map((t) => t.uri).filter(isSong).slice(0, QUEUE_WINDOW);
      first = window.some(isEpisode) ? Promise.resolve(null) : ctx.meta.songs(window).catch(() => null);
      return out;
    });
    if (order) return first;
    await restart(ctx, async ({ now, added, rest }) => {
      if (songUris(rest).length < 2) throw new NothingToShuffle();
      return mix(now, rest, (await moreSongs(ctx, added.length + rest.length, rest)).filter((u) => !added.includes(u)));
    });
    return null;
  },
  /** Moves songs in the queue. `shown`: the upcoming songs as the moves saw them; `moves`: [from, to] pairs, one after another. */
  move_in_queue: async (a, ctx) => {
    const shown = strs(a, "shown");
    const moves = a.moves as Move[];
    const place = (n: unknown) => Number.isInteger(n) && (n as number) >= 0 && (n as number) < shown.length;
    if (!Array.isArray(moves) || moves.length === 0 || !moves.every((m) => Array.isArray(m) && m.length === 2 && m.every(place))) throw bad("moves");
    if (await viaConnect(ctx, (next) => moved(next, shown, moves))) return;
    await restart(ctx, async ({ now, added, rest }) => {
      if (Math.min(...moves.flat()) < added.length) throw new Error("To move songs you added yourself, connect artist and playlist details in Settings.");
      const queue = [...added, ...rest.map((t) => t.uri)];
      const order = moved(queue.map((uri) => ({ uri })), shown, moves).map((t) => t.uri).slice(added.length);
      return listInOrder(now, order, await moreSongs(ctx, queue.length, rest));
    });
  },
  set_shuffle: async (a, ctx) => {
    const t = target(ctx);
    const on = bool(a, "on");
    if (t.local && ctx.runtime.resume) return void showChange(ctx, true, { shuffle: on });
    await send(ctx, t, () => ctx.api.shuffleOn(t.device, on), { shuffle: on });
  },
  set_repeat: async (a, ctx) => {
    const mode = str(a, "mode");
    if (mode !== "off" && mode !== "context" && mode !== "track") throw bad("mode");
    const t = target(ctx);
    if (t.local && ctx.runtime.resume) return void showChange(ctx, true, { repeat: mode });
    await send(ctx, t, () => ctx.api.repeatOn(t.device, mode), { repeat: mode });
  },
  queue: async (a, ctx) => ctx.api.queue(auto(a)),
  add_to_queue: async (a, ctx) => {
    const uri = str(a, "uri");
    await ctx.api.addToQueue(uri);
    ctx.runtime.added = [...(ctx.runtime.added ?? []), uri];
  },
  devices: async (_a, ctx) => {
    ctx.burst();
    return ctx.api.devices();
  },
  transfer_playback: async (a, ctx) => {
    await ctx.api.transferPlayback(str(a, "deviceId"), bool(a, "play"));
    ctx.burst();
  },

  // ---- Library and catalogue ----
  me: async (_a, ctx) => ctx.api.me(),
  my_playlists: async (a, ctx) => ctx.api.myPlaylists(num(a, "offset", 0)),
  playlist: async (a, ctx) => ctx.api.playlist(str(a, "id")),
  // Web API first; playlists the user only follows (empty or 403/404 since Feb 2026) fall back
  // to the metadata service.
  playlist_tracks: async (a, ctx) => {
    const id = str(a, "id");
    const offset = num(a, "offset", 0);
    // The Web API couldn't list this one's first page, so it can't list the next ones either.
    if (offset > 0 && ctx.meta.hasPlaylist(id) && ctx.tokens.load("metadata")) return ctx.meta.playlistTracks(id, offset, META_PAGE);
    let page;
    try {
      page = await ctx.api.playlistItems(id, offset);
    } catch (e) {
      if (!(e instanceof ApiError && (e.status === 403 || e.status === 404))) throw e;
      requireMetadata(ctx);
      return ctx.meta.playlistTracks(id, offset, META_PAGE);
    }
    const tracks = { ...page, items: page.items.map((it, i) => playlistItemTrack(it, page.offset + i)).filter((t) => t !== null) };
    switch (playlistSource(offset, tracks.items.length === 0, ctx.tokens.load("metadata") !== null)) {
      case "web":
        return tracks;
      case "metadata":
        return ctx.meta.playlistTracks(id, offset, META_PAGE).catch(() => tracks);
      case "need-playback":
        throw new Error(NOT_CONNECTED);
    }
  },
  search: async (a, ctx) => ctx.api.search(str(a, "q"), strs(a, "types"), num(a, "offset", 0)),
  saved_tracks: async (a, ctx) => ctx.api.savedTracks(num(a, "offset", 0), pageSize(a)),
  saved_albums: async (a, ctx) => ctx.api.savedAlbums(num(a, "offset", 0), pageSize(a)),
  followed_artists: async (a, ctx) => ctx.api.followedArtists(optStr(a, "after")),
  album: async (a, ctx) => ctx.api.album(str(a, "id")),
  album_tracks: async (a, ctx) => ctx.api.albumTracks(str(a, "id"), num(a, "offset", 0)),
  track: async (a, ctx) => ctx.api.track(str(a, "id")),
  artist: async (a, ctx) => ctx.api.artist(str(a, "id")),
  artist_albums: async (a, ctx) => ctx.api.artistAlbums(str(a, "id"), str(a, "groups"), num(a, "offset", 0)),
  artist_top_tracks: async (a, ctx) => {
    requireMetadata(ctx);
    return ctx.meta.artistTopTracks(str(a, "id"));
  },
  /** Total plays per track URI, null where Spotify shows none. */
  track_plays: async (a, ctx) => {
    requireMetadata(ctx);
    return ctx.meta.trackPlays(strs(a, "uris"));
  },
  artist_listeners: async (a, ctx) => {
    requireMetadata(ctx);
    return ctx.meta.monthlyListeners(str(a, "id"));
  },
  recently_played: async (a, ctx) => ctx.api.recentlyPlayed(a.after == null ? null : num(a, "after", 0)),
  top_artists: async (_a, ctx) => ctx.api.topArtists(),
  top_tracks: async (_a, ctx) => ctx.api.topTracks(),
  library_contains: async (a, ctx) => {
    const uris = strs(a, "uris");
    return uris.length === 0 ? [] : ctx.api.libraryContains(uris, auto(a));
  },
  save_to_library: async (a, ctx) => ctx.api.saveToLibrary(strs(a, "uris")),
  remove_from_library: async (a, ctx) => ctx.api.removeFromLibrary(strs(a, "uris")),
  create_playlist: async (a, ctx) => ctx.api.createPlaylist(str(a, "name")),
  add_to_playlist: async (a, ctx) => ctx.api.addToPlaylist(str(a, "playlistId"), strs(a, "uris")),
  edit_playlist: async (a, ctx) => ctx.api.editPlaylist(str(a, "id"), str(a, "name"), str(a, "description")),
  remove_from_playlist: async (a, ctx) => ctx.api.removeFromPlaylist(str(a, "id"), strs(a, "uris"), optStr(a, "snapshotId")),
  move_in_playlist: async (a, ctx) => ctx.api.moveInPlaylist(str(a, "id"), num(a, "from"), num(a, "to"), optStr(a, "snapshotId")),

  lyrics: async (a, ctx) => ctx.lyrics.get(str(a, "uri"), str(a, "artist"), str(a, "title"), str(a, "album"), num(a, "durationMs")),

  take_link: async (_a, ctx) => ctx.links?.take() ?? null,
  /** null: this system can't (Windows, or the app isn't installed). */
  opens_links: async (_a, ctx) => (ctx.links ? ctx.links.ours() : null),
  open_links_here: async (_a, ctx) => {
    await ctx.links?.makeOurs();
    return ctx.links ? ctx.links.ours() : null;
  },

  // ---- Later tasks ----
  check_update: async (_a, ctx) => ctx.updater.check(),
  install_update: async (_a, ctx) => ctx.updater.install(),
};
