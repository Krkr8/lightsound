/** Rows picked in a list. `anchor`: where a range starts. */
export interface Selection { readonly picked: ReadonlySet<number>; readonly anchor: number | null }

export const NONE: Selection = { picked: new Set(), anchor: null };

/** A click on row `i`: alone it picks that row only, with Ctrl one more or less, with Shift all rows from the last one clicked. */
export function select(sel: Selection, i: number, keys: { ctrl?: boolean; shift?: boolean } = {}): Selection {
  if (keys.shift && sel.anchor !== null) {
    const picked = new Set(keys.ctrl ? sel.picked : []);
    for (let r = Math.min(sel.anchor, i); r <= Math.max(sel.anchor, i); r++) picked.add(r);
    return { picked, anchor: sel.anchor };
  }
  if (!keys.ctrl) return { picked: new Set([i]), anchor: i };
  const picked = new Set(sel.picked);
  if (!picked.delete(i)) picked.add(i);
  return { picked, anchor: i };
}

export const selectAll = (count: number): Selection =>
  count ? { picked: new Set(Array.from({ length: count }, (_, i) => i)), anchor: 0 } : NONE;
