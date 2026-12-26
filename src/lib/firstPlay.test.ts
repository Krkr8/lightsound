import { describe, expect, it } from "vitest";
import { firstPlay } from "./firstPlay";
import type { PlayerState } from "./ipc";

const state = (o: Partial<PlayerState> = {}): PlayerState => ({
  trackUri: "spotify:track:a", title: "A", artists: [], album: null, albumUri: null, coverUrl: null, playing: true,
  positionMs: 0, durationMs: 200_000, volume: 0, shuffle: false, repeat: "off", updatedAtMs: 0, device: null, contextUri: null, ...o,
});

function make(hidden = true) {
  const calls: boolean[] = [];
  // Waking the page makes it visible; letting it go hides it again if the window is closed.
  const page = { closed: hidden, awake: false };
  const saw = firstPlay((on) => { calls.push(on); page.awake = on; }, () => page.closed && !page.awake);
  return { saw, calls, page };
}

describe("firstPlay", () => {
  it("wakes a hidden page for its first song and lets it go once the song moves", () => {
    const { saw, calls } = make();
    saw(state());
    expect(calls).toEqual([true]);
    saw(state());
    expect(calls).toEqual([true]);
    saw(state({ positionMs: 1247 }));
    expect(calls).toEqual([true, false]);
  });

  it("a song moved here starts in its middle: only a later position counts as playing", () => {
    const { saw, calls } = make();
    saw(state({ positionMs: 3318 }));
    saw(state({ positionMs: 3318 }));
    expect(calls).toEqual([true]);
    saw(state({ positionMs: 4000 }));
    expect(calls).toEqual([true, false]);
  });

  it("leaves the page alone once it has played", () => {
    const { saw, calls, page } = make(false);
    saw(state());
    saw(state({ positionMs: 900 }));
    page.closed = true;
    saw(state({ trackUri: "spotify:track:b" }));
    expect(calls).toEqual([]);
  });

  it("a skip before anything played keeps the page awake", () => {
    const { saw, calls } = make();
    saw(state({ positionMs: 10 }));
    saw(state({ trackUri: "spotify:track:b", positionMs: 20 }));
    expect(calls).toEqual([true]);
  });

  it("lets the page go when the song is paused or gone, and wakes it for the next try", () => {
    const { saw, calls } = make();
    saw(state());
    saw(state({ playing: false }));
    expect(calls).toEqual([true, false]);
    saw(state({ trackUri: null, playing: false }));
    expect(calls).toEqual([true, false]);
    saw(state());
    expect(calls).toEqual([true, false, true]);
  });

  it("wakes the page again if the window was opened and closed while the song loads", () => {
    const { saw, calls, page } = make();
    saw(state());
    page.awake = false;
    saw(state());
    expect(calls).toEqual([true, true]);
  });
});
