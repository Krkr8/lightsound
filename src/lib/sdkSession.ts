import { api, events } from "./ipc";
import { APP_NAME } from "./app";
import { engine } from "./engine.svelte";
import { player } from "./player.svelte";
import { firstPlay } from "./firstPlay";
import { SdkPlayer, loadSdk, waitForNetwork } from "./sdk";
import type { PlayerState } from "./ipc";
import { checkWidevine } from "../platform/widevine";

/** Further off than this and the bar and the lyrics get corrected. */
const DRIFT_MS = 250;

/** True when `next` only moves the playhead the way playing time already predicts. */
export function isPositionOnly(prev: PlayerState | null, next: PlayerState): boolean {
  if (!prev || prev.playing !== next.playing) return false;
  const { positionMs: _p, updatedAtMs: _u, ...a } = prev;
  const { positionMs: _p2, updatedAtMs: _u2, ...b } = next;
  if (JSON.stringify(a) !== JSON.stringify(b)) return false;
  const expected = prev.positionMs + (prev.playing ? next.updatedAtMs - prev.updatedAtMs : 0);
  return Math.abs(expected - next.positionMs) < DRIFT_MS;
}

/**
 * Starts Spotify's player in this window and wires it to the main process; returns a stop function.
 * On a rename the player disconnects; the main process then restarts the app (see `restart` in
 * commands.ts).
 */
export function startSdkSession(check: typeof checkWidevine = checkWidevine): () => void {
  if (typeof window === "undefined" || !window.lightsound) return () => {};
  let lastSent: PlayerState | null = null;
  const { wakePage } = window.lightsound;
  const sawState = wakePage ? firstPlay(wakePage, () => document.hidden) : null;
  const sdk = new SdkPlayer({
    load: loadSdk,
    token: () => api.accessToken(),
    ready: (id) => { api.engineReady(id).catch(() => {}); },
    gone: () => { api.engineGone().catch(() => {}); },
    state: (s) => {
      sawState?.(s);
      if (isPositionOnly(lastSent, s)) return;
      lastSent = s;
      api.reportState(s).catch(() => {});
    },
    status: (s) => { engine.status = s; },
    now: Date.now,
    wait: waitForNetwork,
  });
  let cancelled = false;
  const unlisten = [
    events.onEngineCommand((c) => {
      // The bar follows a local volume change at once, even before the SDK has sent any state.
      if (c.op === "volume" && c.value !== undefined) player.state = { ...player.state, volume: c.value };
      sdk.apply(c).catch(() => {});
    }),
    events.onDeviceRenamed(() => sdk.stop()),
  ];
  check()
    .then(async (w) => {
      if (cancelled) return;
      // Windows: without Widevine in WebView2 the SDK would sit at "starting" forever.
      if (!w.ok) {
        engine.status = { state: "error", message: w.message };
        return;
      }
      const s = await api.getSettings();
      if (cancelled) return;
      player.state = { ...player.state, volume: s.volume };
      return sdk.start(s.device_name ?? APP_NAME, s.volume);
    })
    .catch(() => {});
  return () => {
    cancelled = true;
    sdk.stop();
    unlisten.forEach((p) => p.then((f) => f()).catch(() => {}));
  };
}
