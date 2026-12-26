import { layoutWidths, PANEL_MAX, PANEL_MIN, RAIL, type Widths } from "./layout";
import type { TrackView } from "./trackSort";

export type RightTab = "playing" | "queue" | "devices";

const KEY = "lightsound.layout";

/** What is remembered: the panels' widths, the right panel and its tab, how song lists look, and lyrics in full screen. */
interface Prefs { lib: number; right: number; open: boolean; tab: RightTab; tracks: TrackView; lyrics: boolean }

function loadPrefs(): Prefs {
  let v: Partial<Record<keyof Prefs, unknown>> = {};
  try {
    v = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
  } catch {
    /* unreadable: the defaults */
  }
  const width = (n: unknown, lo: number, dflt: number) => (typeof n === "number" && n >= lo && n <= PANEL_MAX ? n : dflt);
  return {
    lib: width(v.lib, RAIL, PANEL_MIN),
    right: width(v.right, PANEL_MIN, PANEL_MAX),
    open: v.open !== false,
    tab: v.tab === "queue" ? "queue" : "playing",
    tracks: v.tracks === "compact" ? "compact" : "list",
    lyrics: v.lyrics === true,
  };
}

/** Layout state shared by the shell, the player bar and the right panel. */
class UiStore {
  rightOpen = $state(true);
  rightTab = $state<RightTab>("playing");
  /** The "Log out?" confirmation (opened from the avatar menu or the settings page). */
  confirmLogOut = $state(false);
  /** The keyboard shortcuts sheet (Ctrl+/). */
  showShortcuts = $state(false);
  /** Bumped to move focus to the search field (Ctrl+K / Ctrl+L). */
  focusSearch = $state(0);
  windowWidth = $state(typeof window === "undefined" ? 1536 : window.innerWidth);
  windowHeight = $state(typeof window === "undefined" ? 794 : window.innerHeight);
  libPref = $state(PANEL_MIN);
  rightPref = $state(PANEL_MAX);
  /** Rows with covers, or one line per song. */
  trackView = $state<TrackView>("list");
  /** Lyrics in full screen. */
  fullLyrics = $state(false);
  /** "Expand Your Library": the library takes over the main panel. */
  libExpanded = $state(false);

  widths: Widths = $derived(layoutWidths(this.windowWidth, this.libPref, this.rightPref, this.rightOpen));

  constructor() {
    if (typeof window !== "undefined") {
      const p = loadPrefs();
      this.libPref = p.lib;
      this.rightPref = p.right;
      this.rightOpen = p.open;
      this.rightTab = p.tab;
      this.trackView = p.tracks;
      this.fullLyrics = p.lyrics;
    }
  }

  /** Clicking a panel button opens that view, or closes the panel if it is already showing. */
  togglePanel(tab: RightTab): void {
    if (this.rightOpen && this.rightTab === tab) this.rightOpen = false;
    else {
      this.rightOpen = true;
      this.rightTab = tab;
    }
  }

  /** "Collapse Your Library" / "Open Your Library": the 72 px icon rail or the normal width. */
  setLibCollapsed(collapsed: boolean): void {
    this.libExpanded = false;
    this.setPanelPrefs({ lib: collapsed ? RAIL : PANEL_MIN });
  }

  setPanelPrefs(p: { lib?: number; right?: number }): void {
    if (p.lib !== undefined) this.libPref = p.lib;
    if (p.right !== undefined) this.rightPref = p.right;
  }

  /** Saves what is remembered; App runs it whenever one of these changes. */
  remember(): void {
    // Not the Devices tab: while it is open, Spotify is asked every few seconds.
    const tab = this.rightTab === "devices" ? "playing" : this.rightTab;
    const prefs: Prefs = { lib: this.libPref, right: this.rightPref, open: this.rightOpen, tab, tracks: this.trackView, lyrics: this.fullLyrics };
    try {
      localStorage.setItem(KEY, JSON.stringify(prefs));
    } catch {
      /* storage unavailable: kept for this session only */
    }
  }
}

export const ui = new UiStore();
