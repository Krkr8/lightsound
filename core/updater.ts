/** In-app updates. The real work is done by electron-updater, behind `UpdateBackend` so tests never touch it. */

export const RELEASES_URL = "https://github.com/Krkr8/lightsound/releases";

/** "nsis" is the Windows installer, updated by Tauri's updater plugin (src/platform/tauri.ts). */
export type InstallKind = "deb" | "rpm" | "nsis";

/** What the UI shows; same shape as 0.x. */
export interface UpdateInfo {
  current: string;
  latest: string;
  available: boolean;
  notes: string | null;
  pageUrl: string;
  kind: InstallKind | null;
  canInstall: boolean;
}

export interface UpdateProgress {
  stage: "downloading" | "installing" | "restarting";
  downloaded: number;
  total: number;
}

export interface UpdateBackend {
  /** How this copy was installed, from electron-updater's package-type; null when unknown. */
  readonly kind: InstallKind | null;
  check(): Promise<{ available: boolean; version: string; notes: string | null }>;
  download(onProgress: (downloaded: number, total: number) => void): Promise<void>;
  /** Runs the installer (the polkit prompt shows) and relaunches. */
  quitAndInstall(): void;
  /** Failures reported by the updater (cancelled polkit prompt, dpkg/dnf errors). Returns an unsubscribe. */
  onError(cb: (e: unknown) => void): () => void;
  /** The app is quitting to finish the install. Returns an unsubscribe. */
  onQuit(cb: () => void): () => void;
}

/** electron-updater's own rule: the build writes 'deb' or 'rpm' into resources/package-type. */
export function detectPackageKind(read: () => string | null): InstallKind | null {
  try {
    const v = read()?.trim();
    return v === "deb" || v === "rpm" ? v : null;
  } catch {
    return null;
  }
}

/** True when pkexec or sudo is on PATH, so the installer can be run with privileges. */
export function hasPrivilegeTool(pathEnv: string | undefined, exists: (file: string) => boolean): boolean {
  const dirs = (pathEnv ?? "").split(":").filter(Boolean);
  return dirs.some((d) => exists(`${d}/pkexec`) || exists(`${d}/sudo`));
}

/** Backend for development builds: nothing to check, nothing to install. */
export function inertBackend(version: string): UpdateBackend {
  return {
    kind: null,
    check: async () => ({ available: false, version, notes: null }),
    download: async () => {},
    quitAndInstall: () => {},
    onError: () => () => {},
    onQuit: () => () => {},
  };
}

/** Plain text for a failure while installing. */
export function installError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/exit code 12[67]|pkexec|dismissed|not authori[sz]ed|authentication|cancel/i.test(msg)) return "The update was cancelled.";
  return `The update couldn't be installed (${msg.replace(/^Error: /, "").split("\n")[0].slice(0, 160)}).`;
}

/** Turns low-level failures into text the user can act on. */
export function friendlyUpdateError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  const code = (e as { code?: unknown } | null)?.code;
  if (/ERR_INTERNET_DISCONNECTED|ERR_NETWORK|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION|ERR_TIMED_OUT|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|fetch failed|due to timeout/i.test(`${msg} ${code ?? ""}`))
    return "Couldn't reach GitHub. Check your internet connection and try again.";
  if (/exit code 12[67]|pkexec|dismissed|not authori[sz]ed|authentication/i.test(msg))
    return "The update was cancelled, or permission to install it was refused.";
  if (/404|not found/i.test(msg) && /release|latest/i.test(msg)) return "No release was found on GitHub.";
  return msg.replace(/^Error: /, "");
}

export class Updater {
  private last: { available: boolean } | null = null;
  private lastInfo: UpdateInfo | null = null;
  private installing = false;

  constructor(
    private readonly o: {
      version: string;
      packaged: boolean;
      backend: UpdateBackend;
      emit: (event: string, payload: unknown) => void;
      /** Whether pkexec or sudo exists; without one the app can't install by itself. */
      canElevate?: () => boolean;
      /** How long to wait for the app to quit after the installer started. */
      installTimeoutMs?: number;
    },
  ) {}

  private devInfo(): UpdateInfo {
    return { current: this.o.version, latest: this.o.version, available: false, notes: null, pageUrl: RELEASES_URL, kind: null, canInstall: false };
  }

  async check(): Promise<UpdateInfo> {
    if (!this.o.packaged) return this.devInfo();
    if (this.installing && this.lastInfo) return this.lastInfo;
    try {
      const r = await this.o.backend.check();
      this.last = { available: r.available };
      const kind = this.o.backend.kind;
      const canElevate = this.o.canElevate?.() ?? true;
      return (this.lastInfo = {
        current: this.o.version,
        latest: r.version,
        available: r.available,
        notes: r.notes,
        pageUrl: RELEASES_URL,
        kind,
        canInstall: r.available && kind !== null && canElevate,
      });
    } catch (e) {
      throw new Error(friendlyUpdateError(e));
    }
  }

  async install(): Promise<void> {
    if (!this.o.packaged) throw new Error("This is a development build and can't update itself.");
    if (this.installing) throw new Error("An update is already being installed.");
    if (this.o.backend.kind === null) throw new Error("This copy can't update itself. Download the new version from the releases page and install it by hand.");
    if (this.o.canElevate && !this.o.canElevate()) throw new Error("Updating needs pkexec or sudo, and neither was found. Install the new version by hand.");
    this.installing = true;
    try {
      if (!this.last) await this.check();
      if (!this.last?.available) throw new Error("LightSound is up to date.");
      const send = (stage: UpdateProgress["stage"], downloaded: number, total: number) =>
        this.o.emit("update-progress", { stage, downloaded, total } satisfies UpdateProgress);
      let done = 0;
      let all = 0;
      try {
        send("downloading", 0, 0);
        await this.o.backend.download((d, t) => {
          done = d;
          all = t;
          send("downloading", d, t);
        });
      } catch (e) {
        throw new Error(friendlyUpdateError(e));
      }
      send("installing", done, all);
      await this.runInstaller(() => send("restarting", done, all));
    } finally {
      this.installing = false;
    }
  }

  /** Starts the installer and waits for the app to quit; a reported error or a stall rejects. */
  private runInstaller(restarting: () => void): Promise<void> {
    const b = this.o.backend;
    return new Promise<void>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const offs: (() => void)[] = [];
      const finish = (fn: () => void) => {
        clearTimeout(timer);
        offs.forEach((f) => f());
        fn();
      };
      offs.push(b.onError((e) => finish(() => reject(new Error(installError(e))))));
      offs.push(b.onQuit(() => finish(resolve)));
      timer = setTimeout(
        () => finish(() => reject(new Error("The update couldn't be installed (the installer didn't finish)."))),
        this.o.installTimeoutMs ?? 60_000,
      );
      try {
        b.quitAndInstall();
        restarting();
      } catch (e) {
        finish(() => reject(new Error(installError(e))));
      }
    });
  }
}
