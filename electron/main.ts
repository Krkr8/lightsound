import { app, BrowserWindow, Menu, Tray, components, dialog, ipcMain, safeStorage, session, shell, webFrameMain, type WebContents } from "electron";
import { execFile } from "node:child_process";
import { rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { dispatch, toEnvelope } from "../core/bridge";
import { allowPermission, startupFailureMessage } from "./security";
import { LyricsClient } from "../core/lyrics";
import { MetadataClient } from "../core/metadata/client";
import { ConnectClient } from "../core/connect";
import { SDK_ORIGIN, mediaShim } from "../core/mediaShim";
import { LoginGate, registry, type Ctx, type Runtime } from "../core/commands";
import { startServer } from "./server";
import { SettingsStore } from "../core/settings";
import { fileSettingsIo, settingsFilePath } from "./settingsFile";
import { TokenStore } from "./tokens";
import { Auth, METADATA_CLIENT_ID } from "../core/auth";
import { signIn } from "./signIn";
import { Budget } from "../core/budget";
import { Poller } from "../core/poller";
import { WebApi } from "../core/webapi";
import { Updater, inertBackend } from "../core/updater";
import { canElevate, electronUpdaterBackend } from "./updater-backend";
import { createTray, showWindow } from "./tray";
import { migrateFromLegacy, type MigrateIo } from "./migrate";
import { DesktopLinks } from "./links";

app.setPath("userData", join(homedir(), ".config", "lightsound"));

const settings = new SettingsStore(fileSettingsIo(settingsFilePath()));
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
let tokens = new TokenStore(join(homedir(), ".config", "lightsound"), noEncryption);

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
    tokens = new TokenStore(app.getPath("userData"), electronCipher);
    const r = await migrateFromLegacy(migrateIo, tokens, settings, join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "lightsound"));
    if (r === "failed") console.warn("could not migrate the 0.x sign-in; showing sign-in instead");
  } catch (err) {
    console.warn("token setup failed:", (err as Error).message);
  }
}
let win: BrowserWindow | null = null;
let quitting = false;
let tray: Tray | null = null;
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

const emit = (event: string, payload: unknown): void => win?.webContents.send("ls:event", event, payload);
const auth = new Auth(
  {
    load: (k) => tokens.load(k),
    save: (k, t) => tokens.save(k, t),
    clear: (k) => tokens.clear(k),
  } as TokenStore,
  (kind) => (kind === "metadata" ? METADATA_CLIENT_ID : settings.get().client_id),
);
auth.onRevoked((kind) => emit(kind === "webapi" ? "auth-revoked" : "player-disconnected", null));
const budget = new Budget((e, p) => emit(e, p));
// Dev-only: print the rolling one-hour Web API call count every minute (release check).
if (process.env.LIGHTSOUND_LOG_BUDGET) {
  setInterval(() => console.log("BUDGET", JSON.stringify({ at: new Date().toISOString(), ...budget.perHour() })), 60_000).unref();
}
const api = new WebApi(auth, { budget });
const links = new DesktopLinks(process.argv);
const runtime: Runtime = { engineDeviceId: null, remoteActive: false, lastState: null, localState: null };

const poller = new Poller({ api, runtime, emit, budget });
const ctx: Ctx = {
  emit,
  settings,
  api,
  auth,
  tokens: { load: (k) => tokens.load(k), save: (k, t) => tokens.save(k, t), clear: (k) => tokens.clear(k) },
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
  updater: new Updater({
    version: app.getVersion(),
    packaged: app.isPackaged,
    backend: app.isPackaged ? electronUpdaterBackend() : inertBackend(app.getVersion()),
    canElevate,
    emit,
  }),
};

/** Only accept IPC from the main frame of our own window. */
function trusted(sender: WebContents): boolean {
  return !!win && sender === win.webContents;
}

function registerIpc(): void {
  ipcMain.handle("ls:invoke", (e, cmd, args) => {
    if (!trusted(e.sender)) return { ok: false, error: "Untrusted sender" };
    return toEnvelope(dispatch(registry, ctx, cmd, args));
  });
  ipcMain.handle("ls:open-external", (e, url) => {
    if (trusted(e.sender)) openExternal(String(url));
  });
  ipcMain.handle("ls:version", (e) => {
    if (!trusted(e.sender)) throw "Untrusted sender";
    return app.getVersion();
  });
  ipcMain.handle("ls:fullscreen", (e, on) => {
    if (trusted(e.sender)) win?.setFullScreen(!!on);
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
  } catch (err) {
    console.warn("tray unavailable:", (err as Error).message);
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
  const origin = new URL(url).origin;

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

  win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: "#000000",
    title: "LightSound",
    autoHideMenuBar: true,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      preload: join(__dirname, "preload.cjs"),
    },
  });
  win.on("show", () => poller.setVisible(true));
  win.on("restore", () => poller.setVisible(true));
  win.on("focus", () => poller.setVisible(true));
  win.on("hide", () => poller.setVisible(false));
  win.on("minimize", () => poller.setVisible(false));
  win.on("close", (e) => {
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

  setupTray();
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
