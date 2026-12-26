import { app } from "electron";
import { autoUpdater } from "electron-updater";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import tauri from "../src-tauri/tauri.conf.json";
import { detectPackageKind, hasPrivilegeTool, type UpdateBackend } from "../core/updater";
import { verifyUpdate } from "./verifyUpdate";

export const canElevate = () => hasPrivilegeTool(process.env.PATH, existsSync);

/** electron-updater with the GitHub provider (configured in electron-builder.yml). */
export function electronUpdaterBackend(): UpdateBackend {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  const kind = detectPackageKind(() => readFileSync(join(process.resourcesPath, "package-type"), "utf8"));
  let version = "";
  let progress: ((downloaded: number, total: number) => void) | null = null;
  autoUpdater.on("download-progress", (p) => progress?.(p.transferred, p.total));
  return {
    kind,
    async check() {
      const r = await autoUpdater.checkForUpdates();
      version = r?.updateInfo.version ?? "";
      const notes = r?.updateInfo.releaseNotes;
      return {
        available: r?.isUpdateAvailable ?? false,
        version: r?.updateInfo.version ?? autoUpdater.currentVersion.version,
        notes: typeof notes === "string" ? notes : Array.isArray(notes) ? notes.map((n) => n.note).filter(Boolean).join("\n\n") || null : null,
      };
    },
    async download(onProgress) {
      progress = onProgress;
      try {
        const [file] = await autoUpdater.downloadUpdate();
        await verifyUpdate(file, version, tauri.plugins.updater.pubkey);
      } finally {
        progress = null;
      }
    },
    quitAndInstall() {
      // Not silent, so the polkit prompt shows; relaunch afterwards.
      autoUpdater.quitAndInstall(false, true);
    },
    onError(cb) {
      autoUpdater.on("error", cb);
      return () => void autoUpdater.off("error", cb);
    },
    onQuit(cb) {
      app.once("before-quit", cb);
      return () => void app.off("before-quit", cb);
    },
  };
}
