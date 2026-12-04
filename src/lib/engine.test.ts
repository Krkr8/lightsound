import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineStatus } from "./ipc";

const listeners: ((s: EngineStatus) => void)[] = [];
const mocks = vi.hoisted(() => ({
  api: {
    engineStatus: vi.fn(async (): Promise<EngineStatus | null> => ({ state: "starting" })),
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

describe("engineMessage", () => {
  it("says nothing when the player is ready or its status is unknown", () => {
    expect(engineMessage({ state: "ready" }, false)).toBeNull();
    expect(engineMessage(null, false)).toBeNull();
  });

  it("describes a starting player", () => {
    expect(engineMessage({ state: "starting" }, false)).toBe("Starting the player…");
  });

  it("passes error messages through", () => {
    expect(engineMessage({ state: "error", message: "The player stopped. Restarting…" }, false)).toBe(
      "The player stopped. Restarting…",
    );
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
});

describe("controlsBlocked", () => {
  it("blocks play controls only while this computer's player is not ready", () => {
    expect(controlsBlocked({ state: "starting" })).toBe(true);
    expect(controlsBlocked({ state: "error", message: "x" })).toBe(true);
    expect(controlsBlocked({ state: "ready" })).toBe(false);
    expect(controlsBlocked(null)).toBe(false);
  });

  it("never blocks while another device is playing, so its playback stays controllable", () => {
    expect(controlsBlocked({ state: "error", message: "x" }, "Pixel 7")).toBe(false);
    expect(controlsBlocked({ state: "starting" }, "Kitchen speaker")).toBe(false);
    expect(controlsBlocked({ state: "starting" }, null)).toBe(true);
  });
});

describe("EngineStore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listeners.length = 0;
  });

  it("loads the current status, then follows status events", async () => {
    const store = new EngineStore();
    const stop = store.init();
    await flush();
    expect(store.status).toEqual({ state: "starting" });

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

  it("a status set in this window before the initial fetch lands is kept (e.g. no Widevine)", async () => {
    let resolve!: (s: EngineStatus | null) => void;
    mocks.api.engineStatus.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    const store = new EngineStore();
    store.init();
    await flush();
    store.status = { state: "error", message: "no Widevine" };
    resolve(null);
    await flush();
    expect(store.status).toEqual({ state: "error", message: "no Widevine" });
  });

  it("keeps working when the status can't be read", async () => {
    mocks.api.engineStatus.mockRejectedValueOnce("boom");
    const store = new EngineStore();
    store.init();
    await flush();
    expect(store.status).toBeNull();
  });
});
