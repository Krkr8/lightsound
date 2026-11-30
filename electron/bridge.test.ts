import { describe, expect, it, vi } from "vitest";
import { dispatch } from "./bridge";
import type { Ctx } from "./commands";

const ctx = { emit: vi.fn(), settings: { get: () => ({}) }, window: null } as unknown as Ctx;

describe("bridge", () => {
  it("dispatches known commands with args and ctx", async () => {
    const fn = vi.fn(async () => 42);
    await expect(dispatch({ ping: fn }, ctx, "ping", { a: 1 })).resolves.toBe(42);
    expect(fn).toHaveBeenCalledWith({ a: 1 }, ctx);
  });

  it("rejects unknown commands", async () => {
    await expect(dispatch({}, ctx, "nope", {})).rejects.toThrow("Unknown command: nope");
    // inherited Object.prototype members are not commands
    await expect(dispatch({}, ctx, "toString", {})).rejects.toThrow("Unknown command: toString");
    await expect(dispatch({}, ctx, "__proto__", {})).rejects.toThrow("Unknown command: __proto__");
  });

  it("passes command errors through as strings", async () => {
    const reg = { boom: async () => { throw new Error("bad thing"); }, str: async () => { throw "plain"; } };
    await expect(dispatch(reg, ctx, "boom", {})).rejects.toBe("bad thing");
    await expect(dispatch(reg, ctx, "str", {})).rejects.toBe("plain");
  });
});
