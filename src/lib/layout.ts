// Panel widths for the window, following Spotify 1.2.95's rules (measured, see layout.test.ts).

export const PAD = 8;
export const GAP = 8;
export const MAIN_MIN = 416;
export const PANEL_MIN = 280;
export const PANEL_MAX = 420;
export const RAIL = 72;

export type Widths = { lib: number; main: number; right: number; libCollapsed: boolean };

/** Shrinks the panels evenly (none below PANEL_MIN) until `excess` px are freed; returns new widths. */
function shrink(widths: number[], excess: number): number[] {
  const out = [...widths];
  while (excess > 0.5) {
    const open = out.map((w, i) => (w > PANEL_MIN ? i : -1)).filter((i) => i >= 0);
    if (!open.length) break;
    const share = excess / open.length;
    for (const i of open) {
      const take = Math.min(share, out[i] - PANEL_MIN);
      out[i] -= take;
      excess -= take;
    }
  }
  return out.map((w) => Math.round(w));
}

/**
 * Library / main / right widths for a window `width` px wide, given the user's preferred panel
 * widths. Main never drops below MAIN_MIN while something else can give: panels shrink evenly to
 * PANEL_MIN first, then the library collapses to its icon rail, then the right panel shrinks.
 */
export function layoutWidths(width: number, libPref: number, rightPref: number, rightOpen: boolean): Widths {
  const avail = width - 2 * PAD - (rightOpen ? 2 : 1) * GAP;
  const fit = (lib: number, collapsed: boolean): Widths | null => {
    const right = rightOpen ? rightPref : 0;
    const panels = collapsed ? [right] : [lib, right];
    const excess = lib + right + MAIN_MIN - avail;
    const shrunk = excess > 0 ? shrink(rightOpen ? panels : panels.slice(0, -1), excess) : panels;
    const l = collapsed ? lib : shrunk[0];
    const r = rightOpen ? shrunk[shrunk.length - 1] : 0;
    if (l + r + MAIN_MIN > avail && !collapsed) return null;
    return { lib: l, main: avail - l - r, right: r, libCollapsed: collapsed };
  };
  if (libPref <= RAIL) return fit(RAIL, true)!;
  return fit(libPref, false) ?? fit(RAIL, true)!;
}

/** A dragged panel width: clamped to [min, max], or `collapsed` once dragged below `collapseBelow`. */
export function clampPanelWidth(w: number, min: number, max: number, collapseBelow: number, collapsed = min): number {
  if (w < collapseBelow) return collapsed;
  return Math.min(max, Math.max(min, w));
}

const fluid = (w: number, min: number, span: number) => Math.min(min + span, Math.max(min, min + ((w - 600) / 424) * span));

/**
 * Album/playlist/artist header sizes for a main panel `mainWidth` wide in a window `viewportHeight`
 * tall (Spotify 1.2.95's fluid header: cover 128–232 px, spacing 16–24 px, height min(30vh, …)).
 */
export function entityHeader(mainWidth: number, viewportHeight: number): { image: number; spacing: number; height: number } {
  const image = fluid(mainWidth, 128, 104);
  const spacing = fluid(mainWidth, 16, 8);
  const minH = fluid(mainWidth, 186, 90);
  const h = Math.min(viewportHeight * 0.3, fluid(mainWidth, 186, 150), 336);
  return { image, spacing, height: Math.max(minH, h) };
}

const TITLE_SIZES = [96, 64, 48, 32];

/** Header title size: the largest encore step at which the title (`widthAt96` px wide at 96 px) fits. */
export function headerTitleSize(widthAt96: number, available: number, mainWidth: number, kind: "entity" | "artist"): number {
  const cap = mainWidth < 600 ? (kind === "artist" ? 48 : 32) : 96;
  return TITLE_SIZES.find((s) => s <= cap && (widthAt96 * s) / 96 <= available) ?? 32;
}

/** Track list columns for a table `width` px wide (album and date columns drop out as it narrows). */
export function trackColumns(width: number, want: { album: boolean; added: boolean }): { template: string; album: boolean; added: boolean } {
  const album = want.album && width >= 600;
  const added = want.added && width >= 720;
  const cols = ["16px", "minmax(0, 4fr)", album && "minmax(0, 2fr)", added && "minmax(0, 2fr)", "minmax(120px, 1fr)"];
  return { template: cols.filter(Boolean).join(" "), album, added };
}
