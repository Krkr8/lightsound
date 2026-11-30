import { layoutWidths, PANEL_MAX, PANEL_MIN, RAIL, type Widths } from "./layout";

export type RightTab = "playing" | "queue" | "devices";

const KEY = "lightsound.layout";

function loadPrefs(): { lib: number; right: number } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    const ok = (n: unknown, lo: number) => typeof n === "number" && n >= lo && n <= PANEL_MAX;
    return { lib: ok(v.lib, RAIL) ? v.lib : PANEL_MIN, right: ok(v.right, PANEL_MIN) ? v.right : PANEL_MAX };
  } catch {
    return { lib: PANEL_MIN, right: PANEL_MAX };
  }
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
  /** "Expand Your Library": the library takes over the main panel. */
  libExpanded = $state(false);

  widths: Widths = $derived(layoutWidths(this.windowWidth, this.libPref, this.rightPref, this.rightOpen));

  constructor() {
    if (typeof window !== "undefined") {
      const p = loadPrefs();
      this.libPref = p.lib;
      this.rightPref = p.right;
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
    try {
      localStorage.setItem(KEY, JSON.stringify({ lib: this.libPref, right: this.rightPref }));
    } catch {
      /* storage unavailable: keep the widths for this session only */
    }
  }
}

export const ui = new UiStore();
