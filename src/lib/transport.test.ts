import { afterEach, describe, expect, it, vi } from "vitest";
import { appVersion, installMockTransport, invoke, listen, openExternal, setFullscreen, uninstallMockTransport } from "./transport";

type G = { window?: unknown };
const g = globalThis as unknown as G;

afterEach(() => {
  delete g.window;
  uninstallMockTransport();
});

describe("transport", () => {
  it("uses the preload bridge when present", async () => {
    const listeners: Record<string, (p: unknown) => void> = {};
    const off = vi.fn();
    const bridge = {
      invoke: vi.fn(async () => 42),
      listen: vi.fn((ev: string, cb: (p: unknown) => void) => { listeners[ev] = cb; return off; }),
      openExternal: vi.fn(async () => {}),
      version: vi.fn(async () => "1.2.3"),
      setFullscreen: vi.fn(async () => {}),
    };
    g.window = { lightsound: bridge };

    expect(await invoke<number>("seek", { positionMs: 5 })).toBe(42);
    expect(bridge.invoke).toHaveBeenCalledWith("seek", { positionMs: 5 });

    const got: unknown[] = [];
    const unlisten = await listen("player-state", (p) => got.push(p));
    listeners["player-state"]!({ a: 1 });
    expect(got).toEqual([{ a: 1 }]);
    expect(unlisten).toBe(off);

    await openExternal("https://example.com");
    expect(bridge.openExternal).toHaveBeenCalledWith("https://example.com");
    expect(await appVersion()).toBe("1.2.3");
    await setFullscreen(true);
    expect(bridge.setFullscreen).toHaveBeenCalledWith(true);
  });

  it("falls back to the mock transport", async () => {
    const handler = vi.fn(async () => "ok");
    const { emit } = installMockTransport(handler);
    expect(await invoke("get_settings", { x: 1 })).toBe("ok");
    expect(handler).toHaveBeenCalledWith("get_settings", { x: 1 });
    expect(await invoke("next")).toBe("ok");
    expect(handler).toHaveBeenLastCalledWith("next", {});

    const got: unknown[] = [];
    const unlisten = await listen("e", (p) => got.push(p));
    emit("e", 1);
    unlisten();
    emit("e", 2);
    expect(got).toEqual([1]);
  });

  it("rejects without a backend", async () => {
    await expect(invoke("x")).rejects.toThrow("No backend");
    await expect(listen("x", () => {})).rejects.toThrow("No backend");
  });
});
