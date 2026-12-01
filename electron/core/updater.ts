/** In-app updates. The real work is done by electron-updater, behind `UpdateBackend` so tests never touch it. */

export const RELEASES_URL = "https://github.com/Krkr8/lightsound/releases";

export type InstallKind = "deb" | "rpm";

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
}

/** Turns low-level failures into text the user can act on. */
export function friendlyUpdateError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  const code = (e as { code?: unknown } | null)?.code;
  if (/ERR_INTERNET_DISCONNECTED|ERR_NETWORK|ERR_NAME_NOT_RESOLVED|ERR_CONNECTION|ERR_TIMED_OUT|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN/i.test(`${msg} ${code ?? ""}`))
    return "Couldn't reach GitHub. Check your internet connection and try again.";
  if (/exit code 12[67]|pkexec|dismissed|not authori[sz]ed|authentication/i.test(msg))
    return "The update was cancelled, or permission to install it was refused.";
  if (/404|not found/i.test(msg) && /release|latest/i.test(msg)) return "No release was found on GitHub.";
  return msg.replace(/^Error: /, "");
}

export class Updater {
  private last: { available: boolean } | null = null;

  constructor(
    private readonly o: {
      version: string;
      packaged: boolean;
      backend: UpdateBackend;
      emit: (event: string, payload: unknown) => void;
    },
  ) {}

  private devInfo(): UpdateInfo {
    return { current: this.o.version, latest: this.o.version, available: false, notes: null, pageUrl: RELEASES_URL, kind: null, canInstall: false };
  }

  async check(): Promise<UpdateInfo> {
    if (!this.o.packaged) return this.devInfo();
    try {
      const r = await this.o.backend.check();
      this.last = { available: r.available };
      const kind = this.o.backend.kind;
      return {
        current: this.o.version,
        latest: r.version,
        available: r.available,
        notes: r.notes,
        pageUrl: RELEASES_URL,
        kind,
        canInstall: r.available && kind !== null,
      };
    } catch (e) {
      throw new Error(friendlyUpdateError(e));
    }
  }

  async install(): Promise<void> {
    if (!this.o.packaged) throw new Error("This is a development build and can't update itself.");
    if (this.o.backend.kind === null) throw new Error("This copy can't update itself. Download the new version from the releases page and install it by hand.");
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
      send("installing", done, all);
      this.o.backend.quitAndInstall();
      send("restarting", done, all);
    } catch (e) {
      throw new Error(friendlyUpdateError(e));
    }
  }
}
