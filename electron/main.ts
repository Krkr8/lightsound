import { app, BrowserWindow, components, dialog, ipcMain, session, shell, type WebContents } from "electron";
import { homedir } from "node:os";
import { join } from "node:path";
import { dispatch, toEnvelope } from "./bridge";
import { allowPermission, startupFailureMessage } from "./security";
import { registry, type Ctx } from "./commands";
import { startServer } from "./server";

app.setPath("userData", join(homedir(), ".config", "lightsound"));

let win: BrowserWindow | null = null;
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

const ctx: Ctx = {
  emit: (event, payload) => win?.webContents.send("ls:event", event, payload),
  // Stub until the settings store lands (Task 6): 0.x defaults.
  settings: {
    get: () => ({
      client_id: "",
      bitrate: 320,
      normalisation: false,
      cache_size_mb: 1024,
      close_to_tray: false,
      volume: 50,
      engine: "builtin",
      device_name: "LightSound",
    }),
  },
  get window() {
    return win;
  },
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
      preload: join(__dirname, "preload.cjs"),
    },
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

  // Dev-only check that the renderer has no Node globals.
  if (process.env.LIGHTSOUND_CHECK_SANDBOX) {
    wc.on("did-finish-load", async () => {
      const r = await wc.executeJavaScript("[typeof process, typeof require, typeof window.lightsound]");
      console.log("SANDBOX-CHECK", JSON.stringify(r));
    });
  }

  await win.loadURL(url);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("will-quit", () => {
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
