import { edgeScroll } from "./reorder";

/** Less movement than this is a click. */
const THRESHOLD = 5;

/** The gap between rows nearest to `y` (0 is above the first row), and where a row from `from` ends up when it lands there. */
export function gapAt(y: number, rowHeight: number, count: number): number {
  return Math.max(0, Math.min(count, Math.round(y / rowHeight)));
}
export const landsAt = (from: number, gap: number): number => (gap > from ? gap - 1 : gap);

export interface RowDragHost {
  /** Gets the pointer while a row is dragged. */
  table(): HTMLElement | null;
  scroller(): HTMLElement;
  /** Where the first row starts, in window coordinates. */
  top(): number;
  rowHeight(): number;
  count(): number;
  drop(from: number, to: number): void;
}

/**
 * Drags a row of a list that only draws the rows on screen: a line shows where it would land.
 * Pointer events rather than HTML drag and drop: the Windows shell takes those events for itself.
 */
export class RowDrag {
  now = $state.raw<{ from: number; gap: number; x: number; y: number } | null>(null);
  #press: { id: number; from: number; x: number; y: number } | null = null;
  #at = { x: 0, y: 0 };
  #frame = 0;

  constructor(private readonly host: RowDragHost) {}

  down(e: PointerEvent, row: number): void {
    // Fingers scroll the list; buttons and links are pressed.
    if (e.button !== 0 || !e.isPrimary || e.pointerType === "touch" || this.#press) return;
    if ((e.target as HTMLElement).closest("button, a, input")) return;
    this.#press = { id: e.pointerId, from: row, x: e.clientX, y: e.clientY };
  }

  move(e: PointerEvent): void {
    const p = this.#press;
    if (!p || e.pointerId !== p.id) return;
    if (e.buttons === 0) return this.stop(); // let go outside the window
    this.#at = { x: e.clientX, y: e.clientY };
    if (!this.now) {
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < THRESHOLD) return;
      this.host.table()?.setPointerCapture(p.id);
      this.#frame = requestAnimationFrame(this.#scroll);
    }
    this.#follow();
  }

  up(e: PointerEvent): void {
    const d = this.now;
    if (!this.#press || e.pointerId !== this.#press.id) return;
    this.stop();
    if (!d) return;
    // The click that follows belongs to the drag.
    const swallow = (c: Event) => { c.stopPropagation(); c.preventDefault(); };
    window.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", swallow, { capture: true }));
    const to = landsAt(d.from, d.gap);
    if (to !== d.from) this.host.drop(d.from, to);
  }

  stop = (): void => {
    cancelAnimationFrame(this.#frame);
    const t = this.host.table();
    if (this.#press && t?.hasPointerCapture(this.#press.id)) t.releasePointerCapture(this.#press.id);
    this.#press = null;
    this.now = null;
  };

  #follow(): void {
    if (!this.#press) return;
    this.now = { from: this.#press.from, gap: gapAt(this.#at.y - this.host.top(), this.host.rowHeight(), this.host.count()), ...this.#at };
  }

  #scroll = (): void => {
    if (!this.now) { if (this.#press) this.#frame = requestAnimationFrame(this.#scroll); return; }
    const s = this.host.scroller();
    const box = s.getBoundingClientRect();
    const by = edgeScroll(this.#at.y, box.top, box.bottom);
    if (by) { s.scrollTop += by; this.#follow(); }
    this.#frame = requestAnimationFrame(this.#scroll);
  };
}
