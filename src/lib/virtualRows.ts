/** Which rows of a long list are on screen, so only those are rendered between two spacers. */

export type VisibleRangeInput = {
  /** The scrolling container's scrollTop. */
  scrollTop: number;
  /** The scrolling container's visible height. */
  viewportHeight: number;
  /** Where the first row starts, in the container's content coordinates. */
  tableTop: number;
  rowHeight: number;
  count: number;
  /** Extra rows rendered above and below the visible ones. */
  overscan: number;
};

export type VisibleRange = {
  /** First rendered row (inclusive). */
  start: number;
  /** Last rendered row (exclusive). */
  end: number;
  /** Height of the spacer standing in for the rows above `start`. */
  padTop: number;
  /** Height of the spacer standing in for the rows from `end` on. */
  padBottom: number;
};

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi);

export function visibleRange({ scrollTop, viewportHeight, tableTop, rowHeight, count, overscan }: VisibleRangeInput): VisibleRange {
  if (count <= 0) return { start: 0, end: 0, padTop: 0, padBottom: 0 };
  if (!(rowHeight > 0)) return { start: 0, end: count, padTop: 0, padBottom: 0 };
  const top = scrollTop - tableTop;
  const bottom = top + viewportHeight;
  const start = clamp(Math.floor(top / rowHeight) - overscan, 0, count);
  const end = clamp(Math.ceil(bottom / rowHeight) + overscan, start, count);
  return { start, end, padTop: start * rowHeight, padBottom: (count - end) * rowHeight };
}
