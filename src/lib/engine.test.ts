import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineStatus, Settings } from "./ipc";

const listeners: ((s: EngineStatus) => void)[] = [];
const mocks = vi.hoisted(() => ({
  api: {
    engineStatus: vi.fn(async (): Promise<EngineStatus | null> => ({ state: "starting" })),
    getSettings: vi.fn(async () => ({ engine: "browser" }) as Settings),
  },
  unlisten: vi.fn(),
}));
vi.mock("./ipc", () => ({
  api: mocks.api,
  events: {
    onEngineStatus: vi.fn(async (cb: (s: EngineStatus) => void) => {
      listeners.push(cb);
      return mocks.unlisten;
    }),
  },
}));

import { EngineStore, controlsBlocked, engineMessage } from "./engine.svelte";

const flush = () => new Promise((r) => setTimeout(r, 0));
const NO_BROWSER = "Playback needs Brave or Google Chrome with Widevine. Install one, then restart the app.";

describe("engineMessage", () => {
  it("says nothing when the player is ready or its status is unknown", () => {
    expect(engineMessage({ state: "ready" }, false)).toBeNull();
    expect(engineMessage(null, false)).toBeNull();
  });

  it("describes a starting player", () => {
    expect(engineMessage({ state: "starting" }, false)).toBe("Starting the player…");
  });

  it("passes error and missing-browser messages through", () => {
    expect(engineMessage({ state: "error", message: "The player stopped. Restarting…" }, false)).toBe(
      "The player stopped. Restarting…",
    );
    expect(engineMessage({ state: "no_browser", message: NO_BROWSER }, false)).toBe(NO_BROWSER);
  });

  it("asks to reconnect the library when the token predates the player", () => {
    const reconnect = "Reconnect your library to turn on playback.";
    expect(engineMessage(null, true)).toBe(reconnect);
    expect(engineMessage({ state: "starting" }, true)).toBe(reconnect);
    expect(engineMessage({ state: "error", message: "Token rejected" }, true)).toBe(reconnect);
  });

  it("does not nag about reconnecting once the player is ready", () => {
    expect(engineMessage({ state: "ready" }, true)).toBeNull();
  });

  it("keeps the missing-browser hint even when a reconnect is also needed", () => {
    expect(engineMessage({ state: "no_browser", message: NO_BROWSER }, true)).toBe(NO_BROWSER);
  });
});

describe("controlsBlocked", () => {
  it("blocks play controls only while the browser engine is not ready", () => {
    expect(controlsBlocked({ state: "starting" }, "browser")).toBe(true);
    expect(controlsBlocked({ state: "error", message: "x" }, "browser")).toBe(true);
    expect(controlsBlocked({ state: "no_browser", message: "x" }, "browser")).toBe(true);
    expect(controlsBlocked({ state: "ready" }, "browser")).toBe(false);
    expect(controlsBlocked(null, "browser")).toBe(false);
  });

  it("never blocks while another device is playing, so its playback stays controllable", () => {
    expect(controlsBlocked({ state: "no_browser", message: "x" }, "browser", "Pixel 7")).toBe(false);
    expect(controlsBlocked({ state: "starting" }, "browser", "Kitchen speaker")).toBe(false);
    expect(controlsBlocked({ state: "starting" }, "browser", null)).toBe(true);
  });

  it("never blocks the lightweight engine or an unknown engine choice", () => {
    expect(controlsBlocked({ state: "starting" }, "librespot")).toBe(false);
    expect(controlsBlocked({ state: "no_browser", message: "x" }, null)).toBe(false);
  });
});

describe("EngineStore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listeners.length = 0;
  });

  it("loads the current status and engine choice, then follows status events", async () => {
    const store = new EngineStore();
    const stop = store.init();
    await flush();
    expect(store.status).toEqual({ state: "starting" });
    expect(store.engine).toBe("browser");

    listeners[0]({ state: "ready" });
    expect(store.status).toEqual({ state: "ready" });

    stop();
    await flush();
    expect(mocks.unlisten).toHaveBeenCalled();
  });

  it("an event that lands before the initial fetch is not overwritten by it", async () => {
    let resolve!: (s: EngineStatus | null) => void;
    mocks.api.engineStatus.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    const store = new EngineStore();
    store.init();
    await flush();
    listeners[0]({ state: "ready" });
    resolve({ state: "starting" });
    await flush();
    expect(store.status).toEqual({ state: "ready" });
  });

  it("keeps working when the status can't be read", async () => {
    mocks.api.engineStatus.mockRejectedValueOnce("boom");
    mocks.api.getSettings.mockRejectedValueOnce("boom");
    const store = new EngineStore();
    store.init();
    await flush();
    expect(store.status).toBeNull();
    expect(store.engine).toBeNull();
  });
});
