import { app, BrowserWindow, Menu, Tray, components, dialog, ipcMain, safeStorage, screen, session, shell, webFrameMain, type IpcMainInvokeEvent } from "electron";
import { execFile } from "node:child_process";
import { rm } from "node:fs/promises";
import { arch, homedir, release } from "node:os";
import { join } from "node:path";
import { dispatch, toEnvelope } from "../core/bridge";
import { allowPermission, fromOurPage, startupFailureMessage } from "./security";
import { LyricsClient } from "../core/lyrics";
import { MetadataClient } from "../core/metadata/client";
import { ConnectClient } from "../core/connect";
import { SDK_ORIGIN, mediaShim } from "../core/mediaShim";
import { LoginGate, registry, type Ctx, type Runtime } from "../core/commands";
import { startServer } from "./server";
import { SettingsStore, limitStore } from "../core/settings";
import { LastSong } from "../core/lastSong";
import { fileLastStore, fileSettingsIo, settingsFilePath } from "./settingsFile";
import { TokenStore } from "./tokens";
import { Auth, METADATA_CLIENT_ID } from "../core/auth";
import { signIn } from "./signIn";
import { Budget } from "../core/budget";
import type { PlayerState } from "../core/models";
import { Poller } from "../core/poller";
import { WebApi } from "../core/webapi";
import { Updater, inertBackend } from "../core/updater";
import { canElevate, electronUpdaterBackend } from "./updater-backend";
import { createTray, showWindow, type AppTray } from "./tray";
import { traySong } from "../core/trayText";
import { ErrorLog } from "../core/report";
import { Autostart, HIDDEN } from "./autostart";
import { configBase, configDir, moveOldProfile } from "./configDir";
import { MIN, openAt } from "./windowPlace";
import { migrateFromLegacy, type MigrateIo } from "./migrate";
import { DesktopLinks } from "./links";

const dir = configDir();
try {
  moveOldProfile(dir, join(homedir(), ".config", "lightsound"));
} catch (err) {
  console.warn("could not move the old profile:", (err as Error).message);
}
app.setPath("userData", dir);

const settings = new SettingsStore(fileSettingsIo(settingsFilePath(dir)));
// Chromium reads this before the app is ready. Its cache holds played songs and covers; left alone it grows
// to hundreds of MB.
app.commandLine.appendSwitch("disk-cache-size", String(settings.get().disk_cache_mb * 1024 * 1024));
const noEncryption = { isAvailable: () => false, encrypt: () => Buffer.alloc(0), decrypt: () => "" };
const electronCipher = {
  isAvailable: () => safeStorage.isEncryptionAvailable(),
  encrypt: (s: string) => safeStorage.encryptString(s),
  decrypt: (b: Buffer) => safeStorage.decryptString(b),
};
// Starts memory-only; initTokens swaps in the encrypted store once the app is ready.
let tokens = new TokenStore(dir, noEncryption);

const migrateIo: MigrateIo = {
  secretTool: (args) =>
    new Promise((resolve) => {
      execFile("secret-tool", args, { timeout: 10_000 }, (err, stdout) => resolve(err || !stdout ? null : stdout));
    }),
  rmrf: (p) => rm(p, { recursive: true, force: true }),
};

/** Opens the token store and moves a 0.x sign-in over once. Never blocks or fails startup. */
async function initTokens(): Promise<void> {
  try {
    tokens = new TokenStore(dir, electronCipher);
    const r = await migrateFromLegacy(migrateIo, tokens, settings, join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "lightsound"));
    if (r === "failed") console.warn("could not migrate the 0.x sign-in; showing sign-in instead");
  } catch (err) {
    console.warn("token setup failed:", (err as Error).message);
  }
}
let win: BrowserWindow | null = null;
let quitting = false;
let tray: AppTray | null = null;
let closeServer = null as (() => Promise<void>) | null;

/** http(s) goes to the system browser; everything else is dropped. */
function openExternal(url: string): void {
  try {
    const u = new URL(url);
    if (u.protocol === "http:" || u.protocol === "https:") void shell.openExternal(u.toString());
  } catch {
    /* not a URL */
  }
}

const emit = (event: string, payload: unknown): void => {
  if (event === "player-state") tray?.song(traySong(payload as PlayerState));
  win?.webContents.send("ls:event", event, payload);
};
const log = new ErrorLog();
const auth = new Auth(
  {
    load: (k) => tokens.load(k),
    save: (k, t) => tokens.save(k, t),
    clear: (k) => tokens.clear(k),
  } as TokenStore,
  (kind) => (kind === "metadata" ? METADATA_CLIENT_ID : settings.get().client_id),
);
auth.onRevoked((kind) => emit(kind === "webapi" ? "auth-revoked" : "player-disconnected", null));
const budget = new Budget((e, p) => emit(e, p), Date.now, limitStore(settings));
// Dev-only: print the rolling one-hour Web API call count every minute (release check).
if (process.env.LIGHTSOUND_LOG_BUDGET) {
  setInterval(() => console.log("BUDGET", JSON.stringify({ at: new Date().toISOString(), ...budget.perHour() })), 60_000).unref();
}
const api = new WebApi(auth, { budget });
const links = new DesktopLinks(process.argv);
const runtime: Runtime = { engineDeviceId: null, remoteActive: false, lastState: null, localState: null };

const last = new LastSong(fileLastStore(join(dir, "last-song.json")), runtime);
last.restore(settings.get().volume);

const poller = new Poller({ api, runtime, emit, budget });
const ctx: Ctx = {
  emit,
  settings,
  api,
  auth,
  tokens: { load: (k) => tokens.load(k), save: (k, t) => tokens.save(k, t), clear: (k) => tokens.clear(k), kept: () => tokens.kept() },
  runtime,
  lyrics: new LyricsClient({ version: app.getVersion() }),
  meta: new MetadataClient({ token: (force) => auth.accessToken("metadata", force) }),
  connect: new ConnectClient({ token: (force) => auth.accessToken("metadata", force) }),
  poke: () => poller.poke(),
  sending: (newSong) => poller.sending(newSong),
  burst: () => poller.burst(),
  setLocalPlaying: (v) => poller.setLocalPlaying(v),
  signIn: (o) => signIn({ ...o, open: (url) => shell.openExternal(url) }),
  login: new LoginGate(),
  last,
  restart: () => {
    // Give the page a moment to disconnect its player and show the notice. The relaunched
    // process inherits this environment, and Chromium has set CHROME_DESKTOP in it, which
    // breaks the castLabs sandbox (castlabs/electron-releases#165): clear it first.
    setTimeout(() => {
      delete process.env.CHROME_DESKTOP;
      app.relaunch();
      app.quit();
    }, 800);
  },
  links: app.isPackaged ? links : undefined,
  autostart: app.isPackaged ? new Autostart(configBase()) : undefined,
  log,
  about: () => [
    `LightSound ${app.getVersion()}${app.isPackaged ? "" : " (from source)"}`,
    `System: Linux ${release()} ${arch()}, ${process.env.XDG_CURRENT_DESKTOP || "unknown desktop"}, ${process.env.XDG_SESSION_TYPE || "unknown session"}`,
    `Electron ${process.versions.electron}, Chromium ${process.versions.chrome}`,
  ],
  updater: new Updater({
    version: app.getVersion(),
    packaged: app.isPackaged,
    backend: app.isPackaged ? electronUpdaterBackend() : inertBackend(app.getVersion()),
    canElevate,
    emit,
  }),
};

/** Where the interface is served; set before its window opens. */
let ownOrigin: string | null = null;
const trusted = (e: IpcMainInvokeEvent): boolean => !!win && e.sender === win.webContents && fromOurPage(e.senderFrame, ownOrigin);

function registerIpc(): void {
  ipcMain.handle("ls:invoke", (e, cmd, args) => {
    if (!trusted(e)) return { ok: false, error: "Untrusted sender" };
    return toEnvelope(dispatch(registry, ctx, cmd, args));
  });
  ipcMain.handle("ls:open-external", (e, url) => {
    if (trusted(e)) openExternal(String(url));
  });
  ipcMain.handle("ls:version", (e) => {
    if (!trusted(e)) throw "Untrusted sender";
    return app.getVersion();
  });
  ipcMain.handle("ls:fullscreen", (e, on) => {
    if (trusted(e)) win?.setFullScreen(!!on);
  });
}

function trayIconPath(): string {
  return app.isPackaged ? join(process.resourcesPath, "icons", "32x32.png") : join(app.getAppPath(), "build", "icons", "32x32.png");
}

function setupTray(): void {
  if (tray) return;
  try {
    tray = createTray({
      Tray,
      Menu,
      icon: trayIconPath(),
      run: (command) => void dispatch(registry, ctx, command, {}).catch((e) => console.warn("tray command failed:", e)),
      show: () => showWindow(win),
      quit: () => app.quit(),
    });
    tray.song(traySong(runtime.lastState));
  } catch (err) {
    console.warn("tray unavailable:", (err as Error).message);
  }
}

/** Kept while the window still exists: it is asked for its place when it closes or hides. */
function rememberPlace(): void {
  if (!win) return;
  try {
    settings.update({ window: { ...win.getNormalBounds(), maximized: win.isMaximized() } });
  } catch (err) {
    console.warn("could not save the window's place:", (err as Error).message);
  }
}

async function createWindow(): Promise<void> {
  const devUrl = process.env.LIGHTSOUND_DEV_URL;
  let url = devUrl;
  if (!url) {
    const server = await startServer(join(app.getAppPath(), "dist"));
    closeServer = server.close;
    url = `http://127.0.0.1:${server.port}/index.html`;
  }
  const origin = (ownOrigin = new URL(url).origin);

  const ses = session.defaultSession;
  // No spell checking. Turning it off is not enough: Chromium still downloads its dictionary from
  // Google, unless there is no language to check.
  ses.setSpellCheckerLanguages([]);
  ses.setPermissionRequestHandler((_wc, permission, cb, details) => {
    cb(allowPermission(permission, details.requestingUrl ? new URL(details.requestingUrl).origin : "", origin));
  });
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) =>
    allowPermission(permission, requestingOrigin, origin),
  );

  setupTray();
  // Started with the computer. Without a tray there would be no way to open it.
  const hidden = process.argv.includes(HIDDEN) && tray !== null;
  const { window: place } = settings.get();
  win = new BrowserWindow({
    ...openAt(place, screen.getAllDisplays().map((d) => d.workArea)),
    show: !hidden,
    minWidth: MIN.width,
    minHeight: MIN.height,
    backgroundColor: "#000000",
    title: "LightSound",
    autoHideMenuBar: true,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      preload: join(__dirname, "preload.cjs"),
      // The page only knows the language; dates follow LC_TIME.
      additionalArguments: [`--region=${app.getLocaleCountryCode()}`],
    },
  });
  if (hidden) poller.setVisible(false);
  if (place?.maximized) hidden ? win.once("show", () => win?.maximize()) : win.maximize();
  win.on("show", () => poller.setVisible(true));
  win.on("restore", () => poller.setVisible(true));
  win.on("focus", () => poller.setVisible(true));
  win.on("hide", () => poller.setVisible(false));
  win.on("minimize", () => poller.setVisible(false));
  win.on("close", (e) => {
    rememberPlace();
    if (!quitting && settings.get().close_to_tray && tray) {
      e.preventDefault();
      win?.hide();
    }
  });
  win.on("closed", () => {
    win = null;
  });

  const wc = win.webContents;
  wc.on("will-navigate", (event, target) => {
    event.preventDefault();
    if (new URL(target).origin !== origin) openExternal(target);
  });
  wc.setWindowOpenHandler(({ url: target }) => {
    openExternal(target);
    return { action: "deny" };
  });

  // The media notification follows Spotify's player iframe (it plays the audio): give it the
  // track details and route its buttons back to the page. See mediaShim.ts.
  wc.on("did-frame-finish-load", (_e, isMainFrame, frameProcessId, frameRoutingId) => {
    if (isMainFrame) return;
    const frame = webFrameMain.fromId(frameProcessId, frameRoutingId);
    if (!frame || frame.isDestroyed()) return;
    let frameOrigin = "";
    try {
      frameOrigin = new URL(frame.url).origin;
    } catch {
      return;
    }
    if (frameOrigin === SDK_ORIGIN) frame.executeJavaScript(mediaShim(origin)).catch(() => {});
  });

  // Dev-only check that the renderer has no Node globals.
  if (process.env.LIGHTSOUND_CHECK_SANDBOX) {
    wc.on("did-finish-load", async () => {
      const r = await wc.executeJavaScript("[typeof process, typeof require, typeof window.lightsound]");
      console.log("SANDBOX-CHECK", JSON.stringify(r));
    });
  }

  await win.loadURL(url);
  poller.start();
  emit("startup-done", null);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_e, argv) => {
    showWindow(win);
    if (links.given(argv)) emit("open-link", null);
  });
  // Hidden-to-tray is not "closed"; a real close (setting off, or quitting) ends the app.
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => {
    quitting = true;
  });
  app.on("will-quit", () => {
    last.keep();
    tray?.destroy();
    poller.stop();
    void closeServer?.();
  });
  registerIpc();
  void (async () => {
    await app.whenReady();
    try {
      await components.whenReady();
    } catch (err) {
      // Offline first run: the interface works without playback, so carry on.
      console.error("Widevine is not ready:", err);
    }
    await initTokens();
    try {
      await createWindow();
    } catch (err) {
      console.error(err);
      dialog.showErrorBox("LightSound", startupFailureMessage(err));
      await closeServer?.();
      app.quit();
    }
  })();
}
