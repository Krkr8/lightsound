import { api, events } from "./ipc";
import { APP_NAME } from "./app";
import { engine } from "./engine.svelte";
import { player } from "./player.svelte";
import { SdkPlayer, loadSdk } from "./sdk";

/** Starts Spotify's player in this window and wires it to the main process; returns a stop function. */
export function startSdkSession(): () => void {
  if (typeof window === "undefined" || !window.lightsound) return () => {};
  const sdk = new SdkPlayer({
    load: loadSdk,
    token: () => api.accessToken(),
    ready: (id) => { api.engineReady(id).catch(() => {}); },
    gone: () => { api.engineGone().catch(() => {}); },
    state: (s) => { player.state = s; },
    status: (s) => { engine.status = s; },
    now: Date.now,
  });
  let cancelled = false;
  const unlisten = [
    events.onEngineCommand((c) => {
      // The bar follows a local volume change at once, even before the SDK has sent any state.
      if (c.op === "volume" && c.value !== undefined) player.state = { ...player.state, volume: c.value };
      sdk.apply(c).catch(() => {});
    }),
    events.onDeviceRenamed((name) => { sdk.rename(name).catch(() => {}); }),
  ];
  api.getSettings()
    .then((s) => {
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
