// Scroll-wheel volume for the player bar: turns wheel events into whole 5 % steps of the slider.
// A mouse wheel notch is one step. Touchpads send many small deltas; they're added up so a light
// swipe moves a step or two instead of jumping to either end.

/** One step is 5 % of the slider. */
export const STEP_FRACTION = 0.05;
/** A pixel-mode event at least this big is a mouse-wheel notch (browsers send ~50–120 px). */
const NOTCH_MIN_PX = 40;
/** Touchpad pixels that add up to one step. */
const TOUCHPAD_PX_PER_STEP = 60;

export interface WheelLike {
  deltaX: number;
  deltaY: number;
  /** 0 = pixels, 1 = lines, 2 = pages (WheelEvent.deltaMode). */
  deltaMode: number;
}

/** Collects wheel events and hands out whole steps: positive = louder (wheel up). */
export class WheelSteps {
  #acc = 0;

  push(e: WheelLike): number {
    // Sideways scrolling (touchpad swipes, tilt wheels) isn't a volume gesture.
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.deltaY === 0) return 0;
    const up = e.deltaY < 0 ? 1 : -1;
    if (e.deltaMode !== 0 || Math.abs(e.deltaY) >= NOTCH_MIN_PX) {
      this.#acc = 0; // a real notch: drop any touchpad remainder
      return up;
    }
    // Changing direction starts over, so a touchpad never "owes" steps the other way.
    if (this.#acc !== 0 && Math.sign(this.#acc) !== Math.sign(-e.deltaY)) this.#acc = 0;
    this.#acc += -e.deltaY;
    const steps = Math.trunc(this.#acc / TOUCHPAD_PX_PER_STEP);
    this.#acc -= steps * TOUCHPAD_PX_PER_STEP;
    return steps === 0 ? 0 : steps; // no -0
  }
}

/** The new slider value after `steps`, clamped to 0..max. */
export function stepVolume(volume: number, steps: number, max: number): number {
  const next = volume + steps * STEP_FRACTION * max;
  return Math.round(Math.min(max, Math.max(0, next)));
}

/**
 * Calls `send` at most once per `ms`, always ending with the latest value: the slider moves at
 * once while the engine sees a steady trickle of updates.
 */
export function throttleLatest<T>(send: (v: T) => void, ms: number | (() => number), now = () => Date.now()) {
  const every = typeof ms === "number" ? () => ms : ms;
  let last = -Infinity;
  let pending: { v: T } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    timer = undefined;
    if (!pending) return;
    last = now();
    const { v } = pending;
    pending = null;
    send(v);
  };
  return (v: T) => {
    pending = { v };
    const wait = last + every() - now();
    if (wait <= 0 && !timer) flush();
    else if (!timer) timer = setTimeout(flush, Math.max(0, wait));
  };
}
