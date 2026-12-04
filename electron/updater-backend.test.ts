import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: { once: vi.fn(), off: vi.fn() } }));

import { Updater } from "../core/updater";
import { electronUpdaterBackend, type UpdaterModule } from "./updater-backend";

function fakeUpdater() {
  const listeners: Record<string, ((...a: unknown[]) => void)[]> = {};
  return {
    autoDownload: true,
    autoInstallOnAppQuit: true,
    currentVersion: { version: "1.1.0" },
    on: vi.fn((e: string, cb: (...a: unknown[]) => void) => ((listeners[e] ??= []).push(cb))),
    off: vi.fn(),
    checkForUpdates: vi.fn(async () => ({ isUpdateAvailable: true, updateInfo: { version: "1.2.0", releaseNotes: "Notes" } })),
    downloadUpdate: vi.fn(async () => []),
    quitAndInstall: vi.fn(),
    emit: (e: string, ...a: unknown[]) => listeners[e]?.forEach((cb) => cb(...a)),
  };
}
const mod = (u: ReturnType<typeof fakeUpdater>) => ({ autoUpdater: u }) as unknown as UpdaterModule;

describe("electronUpdaterBackend", () => {
  it("doesn't load electron-updater until something uses it", async () => {
    const load = vi.fn(async () => mod(fakeUpdater()));
    const b = electronUpdaterBackend(load);
    const off = b.onError(() => {});
    off();
    expect(load).not.toHaveBeenCalled();
    await b.check();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("loads it once and sets it up before the first call", async () => {
    const u = fakeUpdater();
    const load = vi.fn(async () => mod(u));
    const b = electronUpdaterBackend(load);
    expect(await b.check()).toEqual({ available: true, version: "1.2.0", notes: "Notes" });
    await b.check();
    expect(load).toHaveBeenCalledTimes(1);
    expect(u.autoDownload).toBe(false);
    expect(u.autoInstallOnAppQuit).toBe(false);
  });

  it("reports download progress and errors registered before the load", async () => {
    const u = fakeUpdater();
    u.downloadUpdate.mockImplementation(async () => (u.emit("download-progress", { transferred: 5, total: 10 }), []));
    const b = electronUpdaterBackend(async () => mod(u));
    const errors: unknown[] = [];
    b.onError((e) => errors.push(e));
    const progress = vi.fn();
    await b.download(progress);
    expect(progress).toHaveBeenCalledWith(5, 10);
    u.emit("error", new Error("dpkg failed"));
    expect(errors).toEqual([new Error("dpkg failed")]);
  });

  it("a failed load gives the same error state as any other failed check", async () => {
    const b = electronUpdaterBackend(async () => { throw new Error("Cannot find module 'electron-updater'"); });
    const u = new Updater({ version: "1.1.0", packaged: true, backend: b, emit: () => {} });
    await expect(u.check()).rejects.toThrow("Cannot find module 'electron-updater'");
    // And a later call tries the load again rather than keeping the failure.
    await expect(b.check()).rejects.toThrow();
  });
});
