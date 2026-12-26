import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LastSong } from "./lastSong";
import type { PlayerState } from "./models";
import type { Runtime } from "./runtime";

const state = (o: Partial<PlayerState> = {}): PlayerState => ({
  trackUri: "spotify:track:a", title: "A", artists: [], album: null, albumUri: null, coverUrl: null, playing: true, positionMs: 1000,
  durationMs: 200_000, volume: 5, shuffle: false, repeat: "off", updatedAtMs: Date.now(), device: null, contextUri: null, ...o,
});
const empty = (): Runtime => ({ engineDeviceId: null, remoteActive: false, lastState: null, localState: null });
function memory(text: string | null = null) {
  const store = { text, load: () => store.text, save: vi.fn((t: string | null) => void (store.text = t)) };
  return store;
}

beforeEach(() => { vi.useFakeTimers({ now: 1_000_000 }); });
afterEach(() => { vi.useRealTimers(); });

it("comes back paused, with its list, and follows the position while it plays", () => {
  const store = memory();
  const rt = { ...empty(), localState: state(), list: ["spotify:track:a", "spotify:track:b"], listFrom: "spotify:playlist:p" };
  new LastSong(store, rt).keep();
  vi.advanceTimersByTime(30_000);
  const next = empty();
  new LastSong(store, next).restore(77);
  expect(next.lastState).toMatchObject({ trackUri: "spotify:track:a", playing: false, positionMs: 31_000, volume: 77 });
  expect(next).toMatchObject({ resume: true, list: rt.list, listFrom: "spotify:playlist:p" });
  expect(next.localState).toBe(next.lastState);
});

it("a list the song isn't from is left out, and a stopped player changes nothing", () => {
  const store = memory();
  const rt: Runtime = { ...empty(), localState: state({ playing: false }), list: ["spotify:track:z"], listFrom: "spotify:playlist:p" };
  const last = new LastSong(store, rt);
  last.keep();
  expect(JSON.parse(store.text!)).toMatchObject({ list: null, listFrom: null });
  rt.localState = state({ trackUri: null });
  last.keep();
  vi.advanceTimersByTime(120_000);
  expect(store.save).toHaveBeenCalledTimes(1);
});

it("a log-out forgets it for good", () => {
  const store = memory();
  const last = new LastSong(store, { ...empty(), localState: state() });
  last.keep();
  last.clear();
  last.keep();
  vi.advanceTimersByTime(60_000);
  expect(store.text).toBeNull();
});

it("a broken file starts empty, and a full disk is no error", () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  for (const text of [null, "", "{", "7", "{}", '{"state":{"trackUri":5}}']) {
    const rt = empty();
    new LastSong(memory(text), rt).restore(1);
    expect(rt.lastState).toBeNull();
  }
  new LastSong({ load: () => null, save: () => { throw new Error("full"); } }, { ...empty(), localState: state() }).keep();
});
