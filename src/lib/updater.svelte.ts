import { api, events, type UpdateInfo, type UpdateProgress } from "./ipc";

export type UpdatePhase = "idle" | "checking" | "current" | "available" | "downloading" | "installing" | "restarting" | "error";

/** First automatic check after start-up, then every few hours while the app stays open. */
export const FIRST_CHECK_MS = 8_000;
export const RECHECK_MS = 6 * 60 * 60 * 1000;

/** Short text for the update button and the settings row. */
export function updateLabel(phase: UpdatePhase, info: UpdateInfo | null, progress: UpdateProgress | null): string {
  switch (phase) {
    case "checking": return "Checking…";
    case "current": return "Up to date";
    case "available": return info ? `Update to ${info.latest}` : "Update";
    case "downloading": {
      const pct = progress && progress.total > 0 ? Math.min(100, Math.floor((progress.downloaded / progress.total) * 100)) : 0;
      return `Downloading ${pct}%`;
    }
    case "installing": return "Installing…";
    case "restarting": return "Restarting…";
    case "error": return "Update failed";
    default: return "Check for updates";
  }
}

/** True while an install is running and the button should not be pressed again. */
export const isBusy = (phase: UpdatePhase) => phase === "checking" || phase === "downloading" || phase === "installing" || phase === "restarting";

/** Update state shared by the top-bar button and the settings page. */
class UpdaterStore {
  info = $state<UpdateInfo | null>(null);
  phase = $state<UpdatePhase>("idle");
  progress = $state<UpdateProgress | null>(null);
  error = $state<string | null>(null);

  /** Asks GitHub for a newer release. `quiet` (automatic checks) keeps failures out of sight. */
  async check(quiet = false): Promise<void> {
    if (isBusy(this.phase)) return;
    const before = this.phase;
    this.phase = "checking";
    try {
      this.info = await api.checkUpdate();
      this.error = null;
      this.phase = this.info.available ? "available" : "current";
    } catch (e) {
      if (quiet) this.phase = before === "available" ? "available" : "idle";
      else {
        this.error = String(e).replace(/^Error: /, "");
        this.phase = "error";
      }
    }
  }

  /** Downloads and installs; on success the app restarts, so this only returns on failure. */
  async install(): Promise<void> {
    if (isBusy(this.phase) || !this.info?.canInstall) return;
    this.phase = "downloading";
    this.progress = null;
    this.error = null;
    try {
      await api.installUpdate();
    } catch (e) {
      this.error = String(e).replace(/^Error: /, "");
      this.phase = "error";
    }
  }

  /** Listens for progress and schedules automatic checks; returns a stop function. */
  init(): () => void {
    const unlisten = events.onUpdateProgress((p) => {
      this.progress = p;
      this.phase = p.stage;
    });
    const first = setTimeout(() => this.check(true), FIRST_CHECK_MS);
    const again = setInterval(() => this.check(true), RECHECK_MS);
    return () => {
      clearTimeout(first);
      clearInterval(again);
      unlisten.then((f) => f());
    };
  }
}

export const updater = new UpdaterStore();
