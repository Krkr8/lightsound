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

import { toEnvelope, fromEnvelope } from "./bridge";

describe("envelope", () => {
  it("round-trips values", async () => {
    const env = await toEnvelope(dispatch({ ok: async () => ({ a: 1 }) }, ctx, "ok", {}));
    expect(env).toEqual({ ok: true, value: { a: 1 } });
    expect(fromEnvelope(env)).toEqual({ a: 1 });
  });
  it("rejects with exactly the command's error string", async () => {
    const env = await toEnvelope(dispatch({ boom: async () => { throw new Error("Not signed in"); } }, ctx, "boom", {}));
    expect(env).toEqual({ ok: false, error: "Not signed in" });
    expect(() => fromEnvelope(env)).toThrow();
    try { fromEnvelope(env); } catch (e) { expect(e).toBe("Not signed in"); }
    const unk = await toEnvelope(dispatch({}, ctx, "zzz", {}));
    try { fromEnvelope(unk); } catch (e) { expect(e).toBe("Unknown command: zzz"); }
  });
});
