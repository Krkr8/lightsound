/**
 * Keyboard shortcuts, the same keys as Spotify's desktop app (its public shortcut list), for the
 * features LightSound has. Keys are matched on the physical key (`code`), so they work with any
 * keyboard layout.
 */
export type ShortcutAction =
  | "playPause" | "next" | "previous" | "seekForward" | "seekBack" | "volumeUp" | "volumeDown"
  | "shuffle" | "repeat" | "like"
  | "search" | "back" | "forward" | "home" | "liked" | "nowPlaying" | "queue" | "preferences"
  | "library" | "libraryPlaylists" | "libraryArtists" | "libraryAlbums"
  | "toggleLeft" | "toggleRight" | "help";

export type KeyInput = {
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  /** Focus is in a text field: typing keys and cursor keys stay with the field. */
  targetIsEditable: boolean;
  /** Focus is on a button, link, slider…: Space presses it instead of toggling playback. */
  targetIsControl: boolean;
};

type Mods = { mod?: boolean; alt?: boolean; shift?: boolean | "any" };
type Binding = {
  action: ShortcutAction;
  code: string;
  mods: Mods;
  /** Also works while typing in a text field. */
  inText?: boolean;
  /** Shown in the help dialog. */
  label: string;
  keys: string[];
};

const B = (action: ShortcutAction, code: string, mods: Mods, label: string, keys: string[], inText = false): Binding =>
  ({ action, code, mods, label, keys, inText });

const BINDINGS: Binding[] = [
  // Basic
  B("search", "KeyK", { mod: true }, "Search", ["Ctrl", "K"], true),
  B("search", "KeyL", { mod: true }, "Search", ["Ctrl", "L"], true),
  B("help", "Slash", { mod: true, shift: "any" }, "Keyboard shortcuts", ["Ctrl", "/"], true),
  B("preferences", "Comma", { mod: true }, "Settings", ["Ctrl", ","], true),
  // Playback
  B("playPause", "Space", {}, "Play / Pause", ["Space"]),
  B("like", "KeyB", { alt: true, shift: true }, "Add to Liked Songs", ["Alt", "Shift", "B"], true),
  B("shuffle", "KeyS", { mod: true }, "Shuffle", ["Ctrl", "S"], true),
  B("repeat", "KeyR", { mod: true }, "Repeat", ["Ctrl", "R"], true),
  B("previous", "ArrowLeft", { mod: true }, "Skip to previous", ["Ctrl", "←"]),
  B("next", "ArrowRight", { mod: true }, "Skip to next", ["Ctrl", "→"]),
  B("seekBack", "ArrowLeft", { shift: true }, "Seek backward", ["Shift", "←"]),
  B("seekForward", "ArrowRight", { shift: true }, "Seek forward", ["Shift", "→"]),
  B("volumeUp", "ArrowUp", { mod: true }, "Raise volume", ["Ctrl", "↑"]),
  B("volumeDown", "ArrowDown", { mod: true }, "Lower volume", ["Ctrl", "↓"]),
  // Navigation
  B("back", "ArrowLeft", { alt: true }, "Back", ["Alt", "←"], true),
  B("forward", "ArrowRight", { alt: true }, "Forward", ["Alt", "→"], true),
  B("home", "KeyH", { alt: true, shift: true }, "Home", ["Alt", "Shift", "H"], true),
  B("liked", "KeyS", { alt: true, shift: true }, "Liked Songs", ["Alt", "Shift", "S"], true),
  B("nowPlaying", "KeyJ", { alt: true, shift: true }, "Now playing", ["Alt", "Shift", "J"], true),
  B("queue", "KeyQ", { alt: true, shift: true }, "Queue", ["Alt", "Shift", "Q"], true),
  B("library", "Digit0", { alt: true, shift: true }, "Your Library", ["Alt", "Shift", "0"], true),
  B("libraryPlaylists", "Digit1", { alt: true, shift: true }, "Your playlists", ["Alt", "Shift", "1"], true),
  B("libraryArtists", "Digit3", { alt: true, shift: true }, "Your artists", ["Alt", "Shift", "3"], true),
  B("libraryAlbums", "Digit4", { alt: true, shift: true }, "Your albums", ["Alt", "Shift", "4"], true),
  // Layout
  B("toggleLeft", "KeyL", { alt: true, shift: true }, "Collapse or open Your Library", ["Alt", "Shift", "L"], true),
  B("toggleRight", "KeyR", { alt: true, shift: true }, "Show or hide the right panel", ["Alt", "Shift", "R"], true),
];

export function matchShortcut(e: KeyInput, isMac: boolean): ShortcutAction | null {
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const otherMod = isMac ? e.ctrlKey : e.metaKey;
  if (otherMod) return null;
  for (const b of BINDINGS) {
    if (b.code !== e.code) continue;
    if (!!b.mods.mod !== mod || !!b.mods.alt !== e.altKey) continue;
    if (b.mods.shift !== "any" && !!b.mods.shift !== e.shiftKey) continue;
    if (e.targetIsEditable && !b.inText) return null;
    if (b.action === "playPause" && e.targetIsControl) return null;
    return b.action;
  }
  return null;
}

/** Keys of a song list that has the focus (TrackTable.svelte handles them). */
const IN_LISTS: [label: string, ...keys: string[][]][] = [
  ["Next or previous song", ["↓"], ["↑"]],
  ["Play the song", ["Enter"]],
  ["Pick several songs", ["Shift", "↓"], ["Shift", "↑"]],
  ["Pick all songs", ["Ctrl", "A"]],
  ["Move a song in your playlist", ["Alt", "↓"], ["Alt", "↑"]],
];

/** For the help dialog: sections in the reference's order, one row per action. */
export const SHORTCUT_SECTIONS: { title: string; items: { action: ShortcutAction | null; label: string; keys: string[][] }[] }[] = (() => {
  const sections: [string, ShortcutAction[]][] = [
    ["Basic", ["search", "help", "preferences"]],
    ["Playback", ["playPause", "like", "shuffle", "repeat", "previous", "next", "seekBack", "seekForward", "volumeUp", "volumeDown"]],
    ["Navigation", ["back", "forward", "home", "liked", "nowPlaying", "queue", "library", "libraryPlaylists", "libraryArtists", "libraryAlbums"]],
    ["Layout", ["toggleLeft", "toggleRight"]],
  ];
  const listed = sections.map(([title, actions]) => ({
    title,
    items: actions.map((action) => {
      const bs = BINDINGS.filter((b) => b.action === action);
      return { action: action as ShortcutAction | null, label: bs[0].label, keys: bs.map((b) => b.keys) };
    }),
  }));
  return [...listed, { title: "Song lists", items: IN_LISTS.map(([label, ...keys]) => ({ action: null, label, keys })) }];
})();

const CONTROL = "input, button, a[href], [role=button], [role=slider], [role=menuitem], [role=tab], [role=option], [role=checkbox], [role=switch], select, summary";

/** Describe the focused element for `matchShortcut`. */
export function targetKind(t: EventTarget | null): { targetIsEditable: boolean; targetIsControl: boolean } {
  const el = t instanceof Element ? t : null;
  const editable = !!el && (
    (el instanceof HTMLInputElement && !["button", "checkbox", "radio", "range", "submit", "reset", "color", "file"].includes(el.type)) ||
    el instanceof HTMLTextAreaElement || (el as HTMLElement).isContentEditable
  );
  return { targetIsEditable: editable, targetIsControl: !editable && !!el?.closest(CONTROL) };
}
