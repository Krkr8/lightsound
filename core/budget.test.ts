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
    b.block(5000, "search");
    b.block(4000, "search");
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith("rate-limited", { until: 5000 });
    expect(b.blockedUntil).toBe(5000);
    t = 5000;
    expect(b.blockedUntil).toBeNull();
  });
  it("limits one group of addresses; the longest counts for automatic calls", () => {
    const b = new Budget(() => {}, () => 1000);
    b.block(5000, "search");
    b.block(9000, "me/tracks");
    expect([b.blocked("search"), b.blocked("me/tracks"), b.blocked("albums")]).toEqual([5000, 9000, null]);
    expect(b.blockedUntil).toBe(9000);
  });
  it("limits survive a restart, but not two days or a change of Client ID", () => {
    const hour = 3_600_000;
    let kept: Record<string, number> = {};
    const store = { load: () => kept, save: (l: Record<string, number>) => void (kept = l) };
    new Budget(() => {}, () => 0, store).block(9 * hour, "search");
    expect(kept).toEqual({ search: 9 * hour });
    const emit = vi.fn();
    const next = new Budget(emit, () => hour, store);
    expect(next.blocked("search")).toBe(9 * hour);
    expect(emit).not.toHaveBeenCalled();
    expect(new Budget(() => {}, () => 9 * hour, store).blocked("search")).toBeNull();
    next.clear();
    expect(kept).toEqual({});
    kept = { search: 50 * hour };
    expect(new Budget(() => {}, () => 0, store).blocked("search")).toBeNull();
  });
});
