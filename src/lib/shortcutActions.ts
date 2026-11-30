import { api, type RepeatMode } from "./ipc";
import { player } from "./player.svelte";
import { router } from "./router.svelte";
import { ui } from "./ui.svelte";
import { library } from "./library.svelte";
import { run, toggleLikedSong } from "./actions";
import { matchShortcut, targetKind, type ShortcutAction } from "./shortcuts";

const MAX_VOL = 65535;
const VOLUME_STEP = MAX_VOL / 10;
const SEEK_STEP_MS = 5000;
const NEXT_REPEAT: Record<RepeatMode, RepeatMode> = { off: "context", context: "track", track: "off" };

function showLibrary(filter: "playlist" | "artist" | "album" | null): void {
  if (ui.widths.libCollapsed) ui.setLibCollapsed(false);
  library.filter = filter;
}

export function runShortcut(action: ShortcutAction): void {
  const s = player.state;
  const hasTrack = !!s.trackUri;
  switch (action) {
    case "playPause": if (hasTrack) run(api.togglePlay()); break;
    case "next": if (hasTrack) run(api.next()); break;
    case "previous": if (hasTrack) run(api.prev()); break;
    case "seekForward": if (hasTrack) run(api.seek(Math.min(s.durationMs, player.position + SEEK_STEP_MS))); break;
    case "seekBack": if (hasTrack) run(api.seek(Math.max(0, player.position - SEEK_STEP_MS))); break;
    case "volumeUp": run(api.setVolume(Math.min(MAX_VOL, s.volume + VOLUME_STEP))); break;
    case "volumeDown": run(api.setVolume(Math.max(0, s.volume - VOLUME_STEP))); break;
    case "shuffle": if (hasTrack) run(api.setShuffle(!s.shuffle)); break;
    case "repeat": if (hasTrack) run(api.setRepeat(NEXT_REPEAT[s.repeat])); break;
    case "like": if (s.trackUri) toggleLikedSong(s.trackUri); break;
    case "search": ui.focusSearch++; break;
    case "back": router.back(); break;
    case "forward": router.forward(); break;
    case "home": router.go({ name: "home" }); break;
    case "liked": router.go({ name: "liked" }); break;
    case "preferences": router.go({ name: "settings" }); break;
    case "nowPlaying": ui.rightOpen = true; ui.rightTab = "playing"; break;
    case "queue": ui.rightOpen = true; ui.rightTab = "queue"; break;
    case "library": showLibrary(null); router.go({ name: "library" }); break;
    case "libraryPlaylists": showLibrary("playlist"); break;
    case "libraryArtists": showLibrary("artist"); break;
    case "libraryAlbums": showLibrary("album"); break;
    case "toggleLeft": ui.setLibCollapsed(!ui.widths.libCollapsed); break;
    case "toggleRight": ui.rightOpen = !ui.rightOpen; break;
    case "help": ui.showShortcuts = !ui.showShortcuts; break;
  }
}

const isMac = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);

const PLAYBACK: ShortcutAction[] = ["playPause", "next", "previous", "seekForward", "seekBack", "volumeUp", "volumeDown", "shuffle", "repeat", "like"];

/** In a modal dialog only the help toggle works; over full screen, playback keys work too. */
function allowedNow(action: ShortcutAction): boolean {
  if (action === "help") return true;
  if (document.querySelector("dialog[open]")) return false;
  if (document.querySelector("[role=dialog]")) return PLAYBACK.includes(action);
  return true;
}

/** The app-wide key listener. Returns the function that removes it. */
export function installShortcuts(): () => void {
  const onKey = (e: KeyboardEvent) => {
    // Never let the webview reload the app (Ctrl+R is Repeat; F5 and Ctrl+Shift+R have no use here).
    const mod = isMac ? e.metaKey : e.ctrlKey;
    const reload = e.code === "F5" || (mod && e.code === "KeyR");
    if (e.defaultPrevented || e.isComposing || (e.repeat && e.code === "Space")) {
      if (reload) e.preventDefault();
      return;
    }
    const action = matchShortcut({ key: e.key, code: e.code, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, metaKey: e.metaKey, ...targetKind(e.target) }, isMac);
    if (reload) e.preventDefault();
    if (!action || !allowedNow(action)) return;
    e.preventDefault();
    runShortcut(action);
  };
  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
}
