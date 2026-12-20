import type { EngineCommand, EngineStatus, PlayerState } from "./ipc";
import { flattenSdkState, sdkStateToPlayerState, sliderGain } from "./sdkState";

/** The parts of `Spotify.Player` we use. */
export interface SdkPlayerLike {
  addListener(event: string, cb: (payload: any) => void): unknown; // eslint-disable-line @typescript-eslint/no-explicit-any
  connect(): Promise<boolean>;
  disconnect(): void;
  setVolume(gain: number): Promise<void>;
  togglePlay(): Promise<void>;
  nextTrack(): Promise<void>;
  previousTrack(): Promise<void>;
  seek(ms: number): Promise<void>;
}
export interface SdkNamespace {
  Player: new (opts: { name: string; getOAuthToken: (cb: (t: string) => void) => void; volume: number }) => SdkPlayerLike;
}

export interface SdkDeps {
  load(): Promise<SdkNamespace>;
  token(): Promise<string>;
  ready(deviceId: string): void;
  gone(): void;
  state(s: PlayerState): void;
  status(s: EngineStatus): void;
  now(): number;
  /** Waits before the next try at loading the player; `attempt` counts from 0. */
  wait?(attempt: number): Promise<void>;
}

const SDK_URL = "https://sdk.scdn.co/spotify-player.js";
let loading: Promise<SdkNamespace> | null = null;

/** 5, 10, 20, 40, then every 60 s; sooner when the network comes back. */
export function waitForNetwork(attempt: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener("online", done);
      resolve();
    };
    const timer = setTimeout(done, Math.min(60_000, 5_000 * 2 ** attempt));
    window.addEventListener("online", done);
  });
}

/** Injects Spotify's script once; `window.onSpotifyWebPlaybackSDKReady` is set before it loads. */
export function loadSdk(): Promise<SdkNamespace> {
  const w = window as unknown as { Spotify?: SdkNamespace; onSpotifyWebPlaybackSDKReady?: () => void };
  if (w.Spotify) return Promise.resolve(w.Spotify);
  loading ??= new Promise<SdkNamespace>((resolve, reject) => {
    w.onSpotifyWebPlaybackSDKReady = () => resolve(w.Spotify as SdkNamespace);
    const el = document.createElement("script");
    el.src = SDK_URL;
    el.async = true;
    el.onerror = () => { loading = null; el.remove(); reject(new Error("Could not load Spotify's player")); };
    document.head.appendChild(el);
  });
  return loading;
}

/** Spotify's Web Playback SDK in this window, reporting to the status and player stores. */
export class SdkPlayer {
  #sdk: SdkNamespace | null = null;
  #player: SdkPlayerLike | null = null;
  #name = "";
  #slider = 0;
  #ready = false;
  #stopped = true;

  constructor(private readonly deps: SdkDeps) {}

  async start(name: string, volume: number): Promise<void> {
    this.#name = name;
    this.#slider = volume;
    this.#stopped = false;
    this.deps.status({ state: "starting" });
    // Opened without a network (or before it is up): keep trying instead of staying silent until a restart.
    for (let attempt = 0; !this.#stopped; attempt++) {
      try {
        this.#sdk = await this.deps.load();
        if (attempt > 0) this.deps.status({ state: "starting" });
        break;
      } catch (e) {
        if (this.#stopped) return;
        const why = e instanceof Error ? e.message : e;
        this.deps.status({ state: "error", message: `The player failed to start (${why}).${this.deps.wait ? " Trying again…" : ""}` });
        if (!this.deps.wait) return;
        await this.deps.wait(attempt);
      }
    }
    if (!this.#stopped && !this.#player) this.#create();
  }

  async apply(cmd: EngineCommand): Promise<void> {
    const p = this.#player;
    if (!p) return;
    switch (cmd.op) {
      case "toggle": return p.togglePlay();
      case "next": return p.nextTrack();
      case "prev": return p.previousTrack();
      case "seek": return p.seek(cmd.value ?? 0);
      case "volume": return this.setSliderVolume(cmd.value ?? 0);
    }
  }

  async setSliderVolume(v: number): Promise<void> {
    this.#slider = v;
    await this.#player?.setVolume(sliderGain(v));
  }

  stop(): void {
    this.#stopped = true;
    this.#discard();
  }

  #discard(): void {
    const p = this.#player;
    this.#player = null;
    p?.disconnect();
    if (this.#ready) { this.#ready = false; this.deps.gone(); }
  }

  #create(): void {
    const sdk = this.#sdk!;
    const p = new sdk.Player({
      name: this.#name,
      getOAuthToken: (cb) => { this.deps.token().then(cb).catch(() => {}); },
      volume: sliderGain(this.#slider),
    });
    this.#player = p;
    const live = (fn: (payload: any) => void) => (payload: any) => { if (this.#player === p) fn(payload); }; // eslint-disable-line @typescript-eslint/no-explicit-any
    for (const kind of ["initialization_error", "authentication_error", "account_error", "playback_error", "autoplay_failed"]) {
      p.addListener(kind, live((e) => {
        const message = (e && e.message) || kind;
        if (kind === "playback_error") return; // transient; the next state event tells the truth
        this.deps.status({
          state: "error",
          message: kind === "account_error" ? "Spotify Premium is required to play music."
            : kind === "authentication_error" ? "Spotify rejected the player's sign-in. Reconnect your library in Settings."
            : `The player failed to start (${message}).`,
        });
      }));
    }
    p.addListener("ready", live(({ device_id }) => {
      this.#ready = true;
      this.deps.ready(device_id);
      this.deps.status({ state: "ready" });
    }));
    p.addListener("not_ready", live(() => {
      if (this.#ready) { this.#ready = false; this.deps.gone(); }
      this.deps.status({ state: "starting" });
    }));
    p.addListener("player_state_changed", live((raw) => {
      this.deps.state(sdkStateToPlayerState(flattenSdkState(raw), this.deps.now(), this.#slider));
    }));
    p.connect().then((ok) => {
      if (!ok && this.#player === p) this.deps.status({ state: "error", message: "The player failed to start (could not connect)." });
    }).catch(() => {});
  }
}
