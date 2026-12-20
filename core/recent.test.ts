import { describe, expect, it, vi } from "vitest";
import { Recent } from "./recent";

describe("Recent", () => {
  it("shares one request and reuses its result until it is too old", async () => {
    let now = 0;
    const load = vi.fn(async () => load.mock.calls.length);
    const r = new Recent<number>(10, 1000, () => now);
    expect(await Promise.all([r.get("a", load), r.get("a", load)])).toEqual([1, 1]);
    now = 999;
    expect(await r.get("a", load)).toBe(1);
    now = 1000;
    expect(await r.get("a", load)).toBe(2);
  });
  it("does not keep failures", async () => {
    const r = new Recent<number>();
    await expect(r.get("a", async () => { throw new Error("offline"); })).rejects.toThrow("offline");
    expect(await r.get("a", async () => 5)).toBe(5);
  });
  it("drops the least recently used entry past the limit, and everything on clear", async () => {
    const r = new Recent<number>(2);
    const load = vi.fn(async () => 1);
    for (const k of ["a", "b", "a", "c"]) await r.get(k, load); // "b" goes, "a" was used since
    expect(load).toHaveBeenCalledTimes(3);
    await r.get("a", load);
    expect(load).toHaveBeenCalledTimes(3);
    await r.get("b", load);
    expect(load).toHaveBeenCalledTimes(4);
    r.clear();
    await r.get("b", load);
    expect(load).toHaveBeenCalledTimes(5);
  });
});
