import type { PlayerState } from "./ipc";

/**
 * Chromium doesn't load music in a page that is hidden and has never played anything: in the
 * Windows app, a first song started from another device while LightSound is in the tray stayed at
 * its first second, shown as playing. `wake(true)` makes the page visible without opening the
 * window until the song moves; after that, songs also load while the page is hidden.
 */
export function firstPlay(wake: (on: boolean) => void, hidden: () => boolean): (s: PlayerState) => void {
  let played = false;
  let awake = false;
  let last: { uri: string; at: number } | null = null;
  const letGo = () => {
    if (awake) wake(false);
    awake = false;
  };
  return (s) => {
    if (played) return;
    if (!s.playing || !s.trackUri) {
      last = null;
      return letGo();
    }
    played = last?.uri === s.trackUri && s.positionMs > last.at;
    if (played) return letGo();
    last = { uri: s.trackUri, at: s.positionMs };
    if (!hidden()) return;
    awake = true;
    wake(true);
  };
}
