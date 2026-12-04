/**
 * The media notification (MPRIS on Linux) shows the media session of the frame that plays the
 * audio. With the Web Playback SDK that is Spotify's own iframe on sdk.scdn.co, which sets no
 * metadata and no next/previous handlers, so the notification showed only the window title.
 *
 * This script runs in that iframe. It mirrors what the page sends (title, artist, album, cover,
 * position, playing) into the iframe's media session and hands the notification's buttons back
 * to the page, which routes them through the normal commands (so another device is controlled
 * too). Messages are accepted only from the parent window at the app's own origin.
 */
export const SDK_ORIGIN = "https://sdk.scdn.co";

const ACTIONS = ["play", "pause", "stop", "nexttrack", "previoustrack", "seekto", "seekforward", "seekbackward"] as const;
const num = (field: string) => `d && typeof d.${field} === "number" ? d.${field} : null`;

export function mediaShim(appOrigin: string): string {
  return `(() => {
  if (window.__lightsoundMedia) return;
  window.__lightsoundMedia = true;
  const APP = ${JSON.stringify(appOrigin)};
  const ms = navigator.mediaSession;
  if (!ms || window.parent === window) return;
  const send = (m) => window.parent.postMessage(Object.assign({ lightsound: true }, m), APP);
  const handlers = () => {
    for (const action of ${JSON.stringify(ACTIONS)}) {
      try {
        ms.setActionHandler(action, (d) => send({ kind: "media-action", action, seekTime: ${num("seekTime")}, seekOffset: ${num("seekOffset")} }));
      } catch (e) { /* action not supported */ }
    }
  };
  handlers();
  window.addEventListener("message", (e) => {
    if (e.origin !== APP || e.source !== window.parent) return;
    const m = e.data;
    if (!m || m.lightsound !== true || m.kind !== "media-state") return;
    try {
      ms.metadata = m.metadata ? new MediaMetadata(m.metadata) : null;
      ms.playbackState = m.playbackState;
      if (m.position) ms.setPositionState(m.position);
      else ms.setPositionState();
    } catch (err) { /* invalid state; the next update fixes it */ }
    // Spotify's player may register its own handlers later; ours win.
    handlers();
  });
  send({ kind: "media-ready" });
})();`;
}
