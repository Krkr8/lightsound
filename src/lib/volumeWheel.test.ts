import { afterEach, describe, expect, it, vi } from "vitest";
import { STEP_FRACTION, WheelSteps, stepVolume, throttleLatest } from "./volumeWheel";

const MAX = 65535;
const wheel = (deltaY: number, deltaMode = 0, deltaX = 0) => ({ deltaX, deltaY, deltaMode });

describe("WheelSteps", () => {
  it("counts one step per mouse-wheel notch, up is louder", () => {
    const w = new WheelSteps();
    expect(w.push(wheel(-100))).toBe(1);
    expect(w.push(wheel(100))).toBe(-1);
    expect(w.push(wheel(-53))).toBe(1); // smaller notches (some toolkits) still count once
    expect(w.push(wheel(3, 1))).toBe(-1); // line mode
    expect(w.push(wheel(-1, 2))).toBe(1); // page mode
  });

  it("adds up touchpad bursts into whole steps", () => {
    const w = new WheelSteps();
    const burst = Array.from({ length: 12 }, () => w.push(wheel(-10))); // 120 px of light swipe
    expect(burst.reduce((a, b) => a + b, 0)).toBe(2);
  });

  it("starts over when a touchpad changes direction", () => {
    const w = new WheelSteps();
    w.push(wheel(-50)); // 50 px up, not yet a step
    expect(w.push(wheel(20))).toBe(0); // reversing doesn't spend the upward remainder
    expect(w.push(wheel(20))).toBe(0);
    expect(w.push(wheel(20))).toBe(-1);
  });

  it("ignores horizontal scrolling", () => {
    const w = new WheelSteps();
    expect(w.push(wheel(-5, 0, 80))).toBe(0);
    expect(w.push(wheel(0))).toBe(0);
  });
});

describe("stepVolume", () => {
  it("moves 5 % of the slider per step", () => {
    expect(stepVolume(MAX / 2, 1, MAX)).toBe(Math.round(MAX / 2 + STEP_FRACTION * MAX));
    expect(stepVolume(MAX / 2, -2, MAX)).toBe(Math.round(MAX / 2 - 2 * STEP_FRACTION * MAX));
  });
  it("clamps at both ends", () => {
    expect(stepVolume(MAX - 100, 3, MAX)).toBe(MAX);
    expect(stepVolume(100, -3, MAX)).toBe(0);
  });
  it("scrolling up from mute unmutes", () => {
    expect(stepVolume(0, 1, MAX)).toBe(Math.round(STEP_FRACTION * MAX));
  });
});

describe("throttleLatest", () => {
  afterEach(() => vi.useRealTimers());

  it("sends at most once per interval and always sends the final value", () => {
    vi.useFakeTimers();
    const sent: number[] = [];
    const send = throttleLatest((v: number) => sent.push(v), 100);
    for (let i = 1; i <= 10; i++) {
      send(i);
      vi.advanceTimersByTime(9); // ten quick scroll steps within 90 ms
    }
    expect(sent).toEqual([1]);
    vi.advanceTimersByTime(100);
    expect(sent).toEqual([1, 10]);
    vi.advanceTimersByTime(500);
    expect(sent).toEqual([1, 10]);
  });
});
