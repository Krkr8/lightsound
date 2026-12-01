import { autoUpdater } from "electron-updater";
import type { InstallKind, UpdateBackend } from "./core/updater";

/** electron-updater with the GitHub provider (configured in electron-builder.yml). */
export function electronUpdaterBackend(): UpdateBackend {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  const name = autoUpdater.constructor.name;
  const kind: InstallKind | null = name === "DebUpdater" ? "deb" : name === "RpmUpdater" ? "rpm" : null;
  let progress: ((downloaded: number, total: number) => void) | null = null;
  autoUpdater.on("download-progress", (p) => progress?.(p.transferred, p.total));
  return {
    kind,
    async check() {
      const r = await autoUpdater.checkForUpdates();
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
        await autoUpdater.downloadUpdate();
      } finally {
        progress = null;
      }
    },
    quitAndInstall() {
      // Not silent, so the polkit prompt shows; relaunch afterwards.
      autoUpdater.quitAndInstall(false, true);
    },
  };
}
