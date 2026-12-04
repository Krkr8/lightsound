import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { visibleInterval } from "./visibleInterval";

class FakeDoc extends EventTarget {
  visibilityState: DocumentVisibilityState = "visible";
  set(state: DocumentVisibilityState) {
    this.visibilityState = state;
    this.dispatchEvent(new Event("visibilitychange"));
  }
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

test("ticks while the page is visible", () => {
  const fn = vi.fn();
  visibleInterval(fn, 250, new FakeDoc());
  vi.advanceTimersByTime(1000);
  expect(fn).toHaveBeenCalledTimes(4);
});

test("stops ticking while hidden and ticks at once when visible again", () => {
  const doc = new FakeDoc();
  const fn = vi.fn();
  visibleInterval(fn, 250, doc);
  doc.set("hidden");
  vi.advanceTimersByTime(10_000);
  expect(fn).not.toHaveBeenCalled();
  doc.set("visible");
  expect(fn).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(500);
  expect(fn).toHaveBeenCalledTimes(3);
});

test("doesn't start ticking when it starts hidden", () => {
  const doc = new FakeDoc();
  doc.visibilityState = "hidden";
  const fn = vi.fn();
  visibleInterval(fn, 250, doc);
  vi.advanceTimersByTime(1000);
  expect(fn).not.toHaveBeenCalled();
});

test("doesn't double up when told it's visible twice", () => {
  const doc = new FakeDoc();
  const fn = vi.fn();
  visibleInterval(fn, 250, doc);
  doc.set("visible");
  fn.mockClear();
  vi.advanceTimersByTime(1000);
  expect(fn).toHaveBeenCalledTimes(4);
});

test("stop ends ticking and listening", () => {
  const doc = new FakeDoc();
  const fn = vi.fn();
  const stop = visibleInterval(fn, 250, doc);
  stop();
  doc.set("hidden");
  doc.set("visible");
  vi.advanceTimersByTime(1000);
  expect(fn).not.toHaveBeenCalled();
});
