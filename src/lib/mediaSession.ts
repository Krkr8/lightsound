import type { PlayerState } from "./ipc";
import { positionAt } from "./player.svelte";

type Action = "play" | "pause" | "stop" | "nexttrack" | "previoustrack" | "seekto" | "seekforward" | "seekbackward";
/** Seconds or a position, as the notification sends them (`seekOffset` for the stepped seeks). */
type ActionDetails = { seekTime?: number; seekOffset?: number };

/** How far the stepped seeks move when the notification gives no offset (as in 0.x). */
export const SEEK_STEP_MS = 10_000;

/** The slice of `navigator.mediaSession` we use, so tests can fake it. */
export interface MediaSessionLike {
  metadata: MediaMetadata | null;
  playbackState: "none" | "paused" | "playing";
  setActionHandler(action: Action, handler: ((d: ActionDetails) => void) | null): void;
  setPositionState?(s: { duration: number; position: number; playbackRate: number }): void;
}

export interface MediaApi {
  togglePlay(): Promise<unknown>;
  next(): Promise<unknown>;
  prev(): Promise<unknown>;
  seek(positionMs: number): Promise<unknown>;
}

export function metadataFor(s: PlayerState): { title: string; artist: string; album: string; artwork: { src: string }[] } | null {
  if (!s.trackUri) return null;
  return {
    title: s.title ?? "",
    artist: s.artists.map((a) => a.name).join(", "),
    album: s.album ?? "",
    artwork: s.coverUrl ? [{ src: s.coverUrl }] : [],
  };
}

export interface MediaSessionDeps {
  session: MediaSessionLike;
  api: MediaApi;
  get(): PlayerState;
  /** Wall clock in ms; defaults to Date.now. */
  now?(): number;
  makeMetadata?(init: NonNullable<ReturnType<typeof metadataFor>>): MediaMetadata;
}

/**
 * Registers handlers that go through our own commands (so a remote Connect device is controlled too)
 * and returns `sync`, which mirrors the player state into the session. Chromium exposes the session
 * as MPRIS on Linux.
 */
export function installMediaSession(d: MediaSessionDeps): () => void {
  const make = d.makeMetadata ?? ((i) => new MediaMetadata(i));
  const hasTrack = () => d.get().trackUri !== null;
  const swallow = (p: Promise<unknown>) => void p.catch(() => {});
  d.session.setActionHandler("play", () => { if (hasTrack() && !d.get().playing) swallow(d.api.togglePlay()); });
  d.session.setActionHandler("pause", () => { if (hasTrack() && d.get().playing) swallow(d.api.togglePlay()); });
  d.session.setActionHandler("stop", () => { if (hasTrack() && d.get().playing) swallow(d.api.togglePlay()); });
  d.session.setActionHandler("nexttrack", () => { if (hasTrack()) swallow(d.api.next()); });
  d.session.setActionHandler("previoustrack", () => { if (hasTrack()) swallow(d.api.prev()); });
  d.session.setActionHandler("seekto", (e) => {
    if (hasTrack() && typeof e.seekTime === "number") swallow(d.api.seek(Math.round(e.seekTime * 1000)));
  });
  const step = (dir: 1 | -1) => (e: ActionDetails) => {
    if (!hasTrack()) return;
    const s = d.get();
    const by = typeof e.seekOffset === "number" ? Math.round(e.seekOffset * 1000) : SEEK_STEP_MS;
    const to = positionAt(s, (d.now ?? Date.now)()) + dir * by;
    swallow(d.api.seek(Math.max(0, Math.min(s.durationMs, to))));
  };
  d.session.setActionHandler("seekforward", step(1));
  d.session.setActionHandler("seekbackward", step(-1));

  let lastKey = "";
  return () => {
    const s = d.get();
    const m = metadataFor(s);
    const key = m ? JSON.stringify(m) : "";
    if (key !== lastKey) {
      lastKey = key;
      d.session.metadata = m ? make(m) : null;
    }
    d.session.playbackState = !m ? "none" : s.playing ? "playing" : "paused";
    if (m && s.durationMs > 0) {
      try {
        d.session.setPositionState?.({ duration: s.durationMs / 1000, position: positionAt(s, (d.now ?? Date.now)()) / 1000, playbackRate: 1 });
      } catch { /* invalid position */ }
    }
  };
}

export const SDK_ORIGIN = "https://sdk.scdn.co";
const ACTIONS: readonly Action[] = ["play", "pause", "stop", "nexttrack", "previoustrack", "seekto", "seekforward", "seekbackward"];
type Init = NonNullable<ReturnType<typeof metadataFor>>;

/** The state a relayed session sends: what `navigator.mediaSession` would hold. */
export type MediaRelayState = {
  metadata: Init | null;
  playbackState: MediaSessionLike["playbackState"];
  position: { duration: number; position: number; playbackRate: number } | null;
};

/**
 * A media session kept somewhere else: Spotify's player iframe on Linux (SdkFrameSession), the
 * app shell on Windows (Rust publishes it to the media flyout). Collects what
 * installMediaSession sets, sends it in one batch, and runs the buttons that come back through
 * `act`. Pass it to installMediaSession with `makeMetadata: plainMetadata`.
 */
export class RelaySession implements MediaSessionLike {
  #metadata: Init | null = null;
  #playbackState: MediaSessionLike["playbackState"] = "none";
  #position: MediaRelayState["position"] = null;
  #handlers = new Map<Action, (d: ActionDetails) => void>();
  #queued = false;

  constructor(private readonly send: (s: MediaRelayState) => void) {}

  get metadata(): MediaMetadata | null {
    return this.#metadata as unknown as MediaMetadata | null;
  }
  set metadata(m: MediaMetadata | null) {
    this.#metadata = m as unknown as Init | null;
    if (!m) this.#position = null;
    this.#schedule();
  }
  get playbackState() {
    return this.#playbackState;
  }
  set playbackState(s: MediaSessionLike["playbackState"]) {
    this.#playbackState = s;
    this.#schedule();
  }
  setPositionState(p: { duration: number; position: number; playbackRate: number }): void {
    this.#position = p;
    this.#schedule();
  }
  setActionHandler(action: Action, handler: ((d: ActionDetails) => void) | null): void {
    if (handler) this.#handlers.set(action, handler);
    else this.#handlers.delete(action);
  }

  /** A button press from wherever the session lives: `{ action, seekTime?, seekOffset? }`. */
  act(m: unknown): void {
    const a = (m && typeof m === "object" ? m : {}) as { action?: unknown; seekTime?: unknown; seekOffset?: unknown };
    if (!ACTIONS.includes(a.action as Action)) return;
    const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
    const details: ActionDetails = {};
    if (finite(a.seekTime)) details.seekTime = a.seekTime;
    if (finite(a.seekOffset)) details.seekOffset = a.seekOffset;
    this.#handlers.get(a.action as Action)?.(details);
  }

  /** Sends the current state now (e.g. when the other side has just loaded). */
  flush(): void {
    this.send({ metadata: this.#metadata, playbackState: this.#playbackState, position: this.#position });
  }

  #schedule(): void {
    if (this.#queued) return;
    this.#queued = true;
    queueMicrotask(() => {
      this.#queued = false;
      this.flush();
    });
  }
}

/**
 * Linux: Chromium shows the session of the frame that plays the audio, which is Spotify's player
 * iframe, not this page. The main process injects a small script there (core/mediaShim.ts); this
 * side sends it the state and receives its buttons.
 */
export class SdkFrameSession extends RelaySession {
  constructor(private readonly frame: () => Window | null) {
    super((s) => frame()?.postMessage({ lightsound: true, kind: "media-state", ...s }, SDK_ORIGIN));
  }

  /** Feed `message` events of this window here. */
  onMessage(e: Pick<MessageEvent, "origin" | "source" | "data">): void {
    const target = this.frame();
    if (e.origin !== SDK_ORIGIN || !target || e.source !== target) return;
    const m = e.data as { lightsound?: unknown; kind?: unknown } | null;
    if (!m || m.lightsound !== true) return;
    if (m.kind === "media-ready") this.flush();
    else if (m.kind === "media-action") this.act(m);
  }
}

/** For SdkFrameSession: metadata crosses frames as a plain object. */
export const plainMetadata = (i: Init) => i as unknown as MediaMetadata;

/** The Web Playback SDK's iframe in this page, if it has loaded. */
export function sdkFrame(doc: Document = document): Window | null {
  return doc.querySelector<HTMLIFrameElement>(`iframe[src^="${SDK_ORIGIN}/"]`)?.contentWindow ?? null;
}
