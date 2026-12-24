// Dragging rows of equal height into a new order.

/** Where the row at `from` lands after being dragged `dy` px. */
export function dropIndex(from: number, dy: number, rowHeight: number, count: number): number {
  return Math.max(0, Math.min(count - 1, from + Math.round(dy / rowHeight)));
}

/** How many rows (-1, 0 or 1) row `i` steps aside while the row at `from` hovers over `to`. */
export function stepAside(i: number, from: number, to: number): number {
  if (i > from && i <= to) return -1;
  if (i < from && i >= to) return 1;
  return 0;
}

export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
}

/** A key per row that stays with its song when rows move; the same song twice gets two keys. */
export function rowKeys(uris: string[]): string[] {
  const seen = new Map<string, number>();
  return uris.map((u) => {
    const n = seen.get(u) ?? 0;
    seen.set(u, n + 1);
    return n ? `${u}#${n}` : u;
  });
}

/** Pixels to scroll this frame when the pointer is `edge` px or closer to the top or bottom; faster nearer to it. */
export function edgeScroll(y: number, top: number, bottom: number, edge = 48, max = 14): number {
  if (y < top + edge) return -Math.ceil(max * Math.min(1, (top + edge - y) / edge));
  if (y > bottom - edge) return Math.ceil(max * Math.min(1, (y - bottom + edge) / edge));
  return 0;
}
