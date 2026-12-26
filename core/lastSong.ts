/** The last song played on this computer, so the next start can go on from there. */
import type { PlayerState } from "./models";
import { positionNow, type Runtime } from "./runtime";

/** The song, paused where it was, and what it played from when that was a plain list. */
export interface Last { state: PlayerState; list: string[] | null; listFrom: string | null }

/** Where it lives: a file on Linux, the page's storage on Windows. */
export interface LastStore { load(): string | null; save(text: string | null): void }

/** While a song plays, its position is saved this often: a power cut costs half a minute at most. */
const EVERY_MS = 30_000;

function read(text: string | null): Last | null {
  try {
    const last = JSON.parse(text ?? "null") as Last | null;
    const s = last?.state;
    if (!s || typeof s.trackUri !== "string" || typeof s.positionMs !== "number" || typeof s.durationMs !== "number" || !Array.isArray(s.artists)) return null;
    return last;
  } catch {
    return null;
  }
}

export class LastSong {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private over = false;

  constructor(private readonly store: LastStore, private readonly runtime: Runtime) {}

  /** Shows the last song in the bar, paused. The player here hasn't loaded it: `runtime.resume` says so. */
  restore(volume: number): void {
    const last = read(this.store.load());
    if (!last) return;
    const rt = this.runtime;
    rt.list = last.list;
    rt.listFrom = last.listFrom;
    rt.localState = rt.lastState = { ...last.state, playing: false, device: null, volume, updatedAtMs: Date.now() };
    rt.resume = true;
  }

  /** After every change of this computer's playback. A player that stopped keeps the song before. */
  keep(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const s = this.runtime.localState;
    if (this.over || !s?.trackUri) return;
    const { list = null, listFrom = null } = this.runtime;
    const inList = list?.includes(s.trackUri) ?? false;
    const last: Last = {
      state: { ...s, playing: false, positionMs: Math.round(positionNow(s)) },
      list: inList ? list : null,
      listFrom: inList ? listFrom : null,
    };
    this.write(JSON.stringify(last));
    if (s.playing) this.timer = setTimeout(() => this.keep(), EVERY_MS);
  }

  /** On log-out: the next account starts empty, whatever the player still reports before the restart. */
  clear(): void {
    this.over = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.write(null);
  }

  private write(text: string | null): void {
    try {
      this.store.save(text);
    } catch (e) {
      console.warn("could not save the last song:", e);
    }
  }
}
