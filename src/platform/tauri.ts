// The Windows backend: the shared core/ registry runs here in the page, and src-tauri/ (Rust)
// does only what a page can't (tokens, sign-in, the settings file, the tray). Installs the same
// `window.lightsound` the Electron preload exposes, so the interface doesn't know the difference.
import { dispatch } from "../../core/bridge";
import { LoginGate, registry, type Ctx, type Runtime } from "../../core/commands";
import { METADATA_CLIENT_ID, NotSignedInError, needsRefresh } from "../../core/auth";
import { Budget } from "../../core/budget";
import { LastSong, type LastStore } from "../../core/lastSong";
import { LyricsClient } from "../../core/lyrics";
import { MetadataClient } from "../../core/metadata/client";
import { ConnectClient } from "../../core/connect";
import { OAuthError, type OAuthCode } from "../../core/oauth";
import type { PlayerState } from "../../core/models";
import { Poller } from "../../core/poller";
import { ErrorLog } from "../../core/report";
import { traySong } from "../../core/trayText";
import { SettingsStore, limitStore } from "../../core/settings";
import type { Token, TokenKind } from "../../core/types";
import { Updater, inertBackend, type UpdateBackend } from "../../core/updater";
import { WebApi } from "../../core/webapi";

type Args = Record<string, unknown>;
type Bridge = NonNullable<Window["lightsound"]>;

/** What the page gets from Tauri; tests pass fakes. */
export interface TauriDeps {
  invoke<T>(cmd: string, args?: Args): Promise<T>;
  /** Events from Rust (the tray). */
  listen(event: string, cb: (payload: unknown) => void): Promise<() => void>;
  /** Scoped to Spotify and LRCLIB in capabilities/main.json; no CORS. */
  fetch: typeof fetch;
  openUrl(url: string): Promise<void>;
  version(): Promise<string>;
  setFullscreen(on: boolean): Promise<void>;
  relaunch(): Promise<void>;
  /** The updater plugin's `check()`; absent in development builds, which don't update. */
  checkUpdate?: () => Promise<PendingUpdate | null>;
}

/** The parts of the updater plugin's `Update` used here. */
export interface PendingUpdate {
  version: string;
  body?: string | null;
  download(onEvent: (e: DownloadEvent) => void): Promise<void>;
  /** On Windows the app quits here and the installer relaunches it, so this never returns. */
  install(): Promise<void>;
}
export type DownloadEvent =
  | { event: "Started"; data: { contentLength?: number } }
  | { event: "Progress"; data: { chunkLength: number } }
  | { event: "Finished" };

/** core/updater.ts's backend over Tauri's updater plugin (the NSIS installer, signed feed). */
export function tauriUpdateBackend(version: string, checkUpdate: () => Promise<PendingUpdate | null>, relaunch: () => Promise<void>): UpdateBackend {
  let pending: PendingUpdate | null = null;
  const errors = new Set<(e: unknown) => void>();
  const quits = new Set<() => void>();
  const sub = <T>(set: Set<T>, cb: T) => (set.add(cb), () => void set.delete(cb));
  return {
    kind: "nsis",
    async check() {
      pending = await checkUpdate();
      return { available: pending !== null, version: pending?.version ?? version, notes: pending?.body ?? null };
    },
    async download(onProgress) {
      if (!pending) throw new Error("No update was found.");
      let done = 0;
      let total = 0;
      await pending.download((e) => {
        if (e.event === "Started") total = e.data.contentLength ?? 0;
        else if (e.event === "Progress") done += e.data.chunkLength;
        else return;
        onProgress(done, total);
      });
    },
    quitAndInstall() {
      const u = pending;
      if (!u) throw new Error("No update was downloaded.");
      u.install().then(
        () => {
          quits.forEach((cb) => cb());
          return relaunch();
        },
        (e) => errors.forEach((cb) => cb(e)),
      ).catch((e) => console.warn("could not restart:", e));
    },
    onError: (cb) => sub(errors, cb),
    onQuit: (cb) => sub(quits, cb),
  };
}

const LAST_KEY = "lightsound.lastSong";
/** The last song, in the page's own storage. */
const pageLastStore: LastStore = {
  load: () => (typeof localStorage === "undefined" ? null : localStorage.getItem(LAST_KEY)),
  save: (text) => {
    if (typeof localStorage === "undefined") return;
    if (text === null) localStorage.removeItem(LAST_KEY);
    else localStorage.setItem(LAST_KEY, text);
  },
};

/** What Rust hands out instead of a token: no refresh token, ever. */
type PublicToken = { access: string; expiresAt: number; scopes: string[] };
const KINDS: TokenKind[] = ["webapi", "metadata"];
const CODES: OAuthCode[] = ["port-in-use", "denied", "state-mismatch", "timeout", "cancelled", "http", "no-refresh-token", "revoked"];

const asToken = (p: PublicToken): Token => ({ access: p.access, refresh: "", expiresAt: p.expiresAt, scopes: p.scopes });

/** Rust rejects with `{ code, message }`; turn it back into the errors core/ expects. */
function fromRust(e: unknown): Error {
  const o = (e && typeof e === "object" ? e : {}) as { code?: unknown; message?: unknown };
  const message = typeof o.message === "string" ? o.message : String(e);
  if (o.code === "not-signed-in") return new NotSignedInError();
  const code = CODES.includes(o.code as OAuthCode) ? (o.code as OAuthCode) : "http";
  return new OAuthError(code, message);
}

export type Backend = Bridge & { ctx: Ctx };

export async function createBackend(d: TauriDeps): Promise<Backend> {
  // Everything the first command needs is read once up front, so core/ stays synchronous.
  const [settingsText, ...stored] = await Promise.all([
    d.invoke<string | null>("settings_read").catch(() => null),
    ...KINDS.map((kind) => d.invoke<PublicToken | null>("token_get", { kind }).catch(() => null)),
  ]);
  let text = settingsText;
  const settings = new SettingsStore({
    read: () => text,
    write: (t) => {
      text = t;
      d.invoke("settings_write", { text: t }).catch((e) => console.warn("could not save settings:", e));
    },
  });

  const cache = new Map<TokenKind, Token>();
  KINDS.forEach((k, i) => {
    const p = stored[i];
    if (p) cache.set(k, asToken(p));
  });

  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  let inTray: string | null = null;
  const showInTray = (song: string | null) => {
    if (song === inTray) return;
    inTray = song;
    d.invoke("tray_song", { song }).catch(() => {});
  };
  const emit = (event: string, payload: unknown): void => {
    if (event === "player-state") showInTray(traySong(payload as PlayerState));
    for (const cb of [...(listeners.get(event) ?? [])]) {
      try {
        cb(payload);
      } catch (e) {
        console.warn(`listener for ${event} failed:`, e);
      }
    }
  };

  const clientId = (kind: TokenKind) => (kind === "metadata" ? METADATA_CLIENT_ID : settings.get().client_id);
  const inflight = new Map<TokenKind, Promise<string>>();
  const refresh = async (kind: TokenKind, force: boolean): Promise<string> => {
    const id = clientId(kind);
    if (!id) throw new OAuthError("http", "Sign-in failed: no Client ID is set");
    try {
      const t = asToken(await d.invoke<PublicToken>("token_access", { kind, clientId: id, force }));
      cache.set(kind, t);
      return t.access;
    } catch (e) {
      const err = fromRust(e);
      if (err instanceof NotSignedInError || (err instanceof OAuthError && err.code === "revoked")) cache.delete(kind);
      if (err instanceof OAuthError && err.code === "revoked") emit(kind === "webapi" ? "auth-revoked" : "player-disconnected", null);
      throw err;
    }
  };
  const auth = {
    /** Same rules as core/auth.ts `Auth`; the refresh itself happens in Rust. */
    accessToken(kind: TokenKind, force = false): Promise<string> {
      const t = cache.get(kind);
      if (!t) return Promise.reject(new NotSignedInError());
      if (!force && !needsRefresh(t)) return Promise.resolve(t.access);
      let p = inflight.get(kind);
      if (!p) {
        p = refresh(kind, force).finally(() => inflight.delete(kind));
        inflight.set(kind, p);
      }
      return p;
    },
  };

  // A 0.x sign-in has no scopes on record; one refresh fills them in, so the app doesn't ask
  // to reconnect the library for nothing.
  for (const kind of KINDS) {
    const t = cache.get(kind);
    if (t && t.scopes.length === 0) await auth.accessToken(kind, true).catch(() => {});
  }

  const version = await d.version().catch(() => "0.0.0");
  const budget = new Budget((e, p) => emit(e, p), Date.now, limitStore(settings));
  const api = new WebApi(auth, { budget, fetch: d.fetch });
  const runtime: Runtime = { engineDeviceId: null, remoteActive: false, lastState: null, localState: null };
  const last = new LastSong(pageLastStore, runtime);
  last.restore(settings.get().volume);
  showInTray(traySong(runtime.lastState));
  const poller = new Poller({ api, runtime, emit, budget });

  const ctx: Ctx = {
    emit,
    settings,
    api,
    auth,
    tokens: {
      load: (k) => cache.get(k) ?? null,
      // Rust stored it already (sign_in); this only updates what the page sees.
      save: (k, t) => void cache.set(k, t),
      clear: (k) => {
        if (k) cache.delete(k);
        else cache.clear();
        d.invoke("token_clear", { kind: k ?? null }).catch((e) => console.warn("could not clear tokens:", e));
      },
    },
    runtime,
    lyrics: new LyricsClient({ version, fetch: d.fetch }),
    meta: new MetadataClient({ token: (force) => auth.accessToken("metadata", force), fetch: d.fetch }),
    connect: new ConnectClient({ token: (force) => auth.accessToken("metadata", force), fetch: d.fetch }),
    poke: () => poller.poke(),
    sending: (newSong) => poller.sending(newSong),
    burst: () => poller.burst(),
    setLocalPlaying: (v) => poller.setLocalPlaying(v),
    signIn: async ({ kind, clientId: id, scopes, redirectPath, cancel }) => {
      if (cancel.aborted) throw new OAuthError("cancelled", "Sign-in cancelled.");
      const onAbort = () => void d.invoke("sign_in_cancel").catch(() => {});
      cancel.addEventListener("abort", onAbort, { once: true });
      try {
        return asToken(await d.invoke<PublicToken>("sign_in", { kind, clientId: id, scopes, redirectPath }));
      } catch (e) {
        throw fromRust(e);
      } finally {
        cancel.removeEventListener("abort", onAbort);
      }
    },
    login: new LoginGate(),
    log: new ErrorLog(),
    about: () => [
      `LightSound ${version}`,
      `System: ${typeof navigator === "undefined" ? "unknown" : navigator.userAgent}`,
    ],
    last,
    restart: () => {
      // Give the page a moment to disconnect its player and show the notice.
      setTimeout(() => void d.relaunch().catch((e) => console.warn("could not restart:", e)), 800);
    },
    updater: new Updater({
      version,
      packaged: !!d.checkUpdate,
      backend: d.checkUpdate ? tauriUpdateBackend(version, d.checkUpdate, d.relaunch) : inertBackend(version),
      emit,
    }),
  };

  const run = (cmd: unknown, args?: unknown) => dispatch(registry, ctx, cmd, args);
  await d.listen("tray-command", (command) => {
    run(command, {}).catch((e) => console.warn("tray command failed:", e));
  });

  if (typeof document !== "undefined") {
    const visible = () => poller.setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", visible);
    visible();
  }
  if (typeof localStorage !== "undefined" && localStorage.getItem("lightsound.logBudget") === "1") {
    // Counting Web API calls on Windows (CONTRIBUTING.md, "Memory and request budget").
    (globalThis as { lightsoundBudget?: () => unknown }).lightsoundBudget = () => budget.perHour();
  }
  poller.start();

  return {
    ctx,
    invoke: (cmd, args) => run(String(cmd), args ?? {}),
    listen: (event, cb) => {
      const set = listeners.get(event) ?? new Set();
      listeners.set(event, set);
      set.add(cb);
      return () => {
        set.delete(cb);
      };
    },
    openExternal: async (url) => {
      let u: URL;
      try {
        u = new URL(url);
      } catch {
        return;
      }
      if (u.protocol === "http:" || u.protocol === "https:") await d.openUrl(u.toString());
    },
    version: async () => version,
    setFullscreen: (on) => d.setFullscreen(!!on),
    wakePage: (on) => void d.invoke("page_wake", { on }).catch((e) => console.warn("could not wake the page:", e)),
    media: {
      update: (state) => void d.invoke("media_update", { update: state }).catch(() => {}),
      onAction: (cb) => {
        let off: (() => void) | null = null;
        let stopped = false;
        // Tauri unlistens asynchronously; nothing may reach `cb` after the caller stopped.
        d.listen("media-action", (a) => { if (!stopped) cb(a); }).then((f) => (stopped ? f() : (off = f))).catch(() => {});
        return () => {
          stopped = true;
          off?.();
        };
      },
    },
  };
}

/**
 * Tauri's HTTP plugin sends the page's address as `Origin`, and Spotify's metadata service answers
 * 403 to a POST that has one. An empty value makes the plugin leave it out (its `unsafe-headers` feature).
 */
export function withoutOrigin(f: typeof fetch): typeof fetch {
  return (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set("Origin", "");
    return f(input, { ...init, headers });
  };
}

async function tauriDeps(): Promise<TauriDeps> {
  const [core, event, http, opener, proc, app, win] = await Promise.all([
    import("@tauri-apps/api/core"),
    import("@tauri-apps/api/event"),
    import("@tauri-apps/plugin-http"),
    import("@tauri-apps/plugin-opener"),
    import("@tauri-apps/plugin-process"),
    import("@tauri-apps/api/app"),
    import("@tauri-apps/api/window"),
  ]);
  // `tauri dev` serves the page from Vite; only a release build (build:web) updates itself.
  const updater = import.meta.env.PROD ? await import("@tauri-apps/plugin-updater") : null;
  return {
    invoke: (cmd, args) => core.invoke(cmd, args),
    listen: (name, cb) => event.listen(name, (e) => cb(e.payload)),
    fetch: withoutOrigin(http.fetch as typeof fetch),
    openUrl: (url) => opener.openUrl(url),
    version: () => app.getVersion(),
    setFullscreen: (on) => win.getCurrentWindow().setFullscreen(on),
    relaunch: () => proc.relaunch(),
    checkUpdate: updater ? () => updater.check() : undefined,
  };
}

/** Sets up `window.lightsound` for the Windows app. Call before mounting the interface. */
export async function install(): Promise<void> {
  const backend = await createBackend(await tauriDeps());
  const { ctx: _ctx, ...bridge } = backend;
  window.lightsound = bridge;
  // Electron sends this once the window has loaded; here, right after the interface mounts.
  setTimeout(() => backend.ctx.emit("startup-done", null), 0);
}
