import { describe, expect, it, vi } from "vitest";
import { Budget } from "./budget";

describe("Budget", () => {
  it("counts automatic and user calls per hour", () => {
    const b = new Budget();
    const now = 10_000_000;
    b.record(true, now - 3_700_000); // too old
    b.record(true, now - 1000);
    b.record(true, now - 500);
    b.record(false, now - 100);
    expect(b.perHour(now)).toEqual({ automatic: 2, user: 1 });
  });
  it("emits rate-limited once per block and clears when it ends", () => {
    let t = 1000;
    const emit = vi.fn();
    const b = new Budget(emit, () => t);
    b.block(5000);
    b.block(4000);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith("rate-limited", { until: 5000 });
    expect(b.blockedUntil).toBe(5000);
    t = 5000;
    expect(b.blockedUntil).toBeNull();
  });
});
