import { app } from "electron";
import type { AppUpdater } from "electron-updater";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { detectPackageKind, hasPrivilegeTool, type UpdateBackend } from "../core/updater";

export const canElevate = () => hasPrivilegeTool(process.env.PATH, existsSync);

export type UpdaterModule = { autoUpdater: AppUpdater };

/**
 * electron-updater with the GitHub provider (configured in electron-builder.yml). The module is
 * loaded on first use (a check, a download), not at start-up; esbuild still bundles it.
 */
export function electronUpdaterBackend(load: () => Promise<UpdaterModule> = () => import("electron-updater")): UpdateBackend {
  const kind = detectPackageKind(() => readFileSync(join(process.resourcesPath, "package-type"), "utf8"));
  let progress: ((downloaded: number, total: number) => void) | null = null;
  const errorListeners = new Set<(e: unknown) => void>();
  let loading: Promise<AppUpdater> | null = null;
  let loaded: AppUpdater | null = null;

  const updater = () =>
    (loading ??= load().then(
      ({ autoUpdater }) => {
        autoUpdater.autoDownload = false;
        autoUpdater.autoInstallOnAppQuit = false;
        autoUpdater.on("download-progress", (p) => progress?.(p.transferred, p.total));
        autoUpdater.on("error", (e) => errorListeners.forEach((cb) => cb(e)));
        return (loaded = autoUpdater);
      },
      (e) => {
        loading = null; // try again next time
        throw e;
      },
    ));

  return {
    kind,
    async check() {
      const u = await updater();
      const r = await u.checkForUpdates();
      const notes = r?.updateInfo.releaseNotes;
      return {
        available: r?.isUpdateAvailable ?? false,
        version: r?.updateInfo.version ?? u.currentVersion.version,
        notes: typeof notes === "string" ? notes : Array.isArray(notes) ? notes.map((n) => n.note).filter(Boolean).join("\n\n") || null : null,
      };
    },
    async download(onProgress) {
      const u = await updater();
      progress = onProgress;
      try {
        await u.downloadUpdate();
      } finally {
        progress = null;
      }
    },
    quitAndInstall() {
      // Only reached after a download, which loaded the module.
      if (!loaded) throw new Error("The update hasn't been downloaded.");
      // Not silent, so the polkit prompt shows; relaunch afterwards.
      loaded.quitAndInstall(false, true);
    },
    onError(cb) {
      errorListeners.add(cb);
      return () => void errorListeners.delete(cb);
    },
    onQuit(cb) {
      app.once("before-quit", cb);
      return () => void app.off("before-quit", cb);
    },
  };
}
