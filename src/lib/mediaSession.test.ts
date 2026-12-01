import { expect, test, vi } from "vitest";
import { installMediaSession, metadataFor, type MediaSessionLike } from "./mediaSession";
import { emptyState } from "./player.svelte";
import type { PlayerState } from "./ipc";

const track: PlayerState = {
  ...emptyState(),
  trackUri: "spotify:track:1",
  title: "Song",
  artists: [{ name: "A", uri: "u1" }, { name: "B", uri: "u2" }],
  album: "Album",
  coverUrl: "https://i/cover.jpg",
  playing: true,
  positionMs: 5000,
  durationMs: 200000,
  updatedAtMs: 0,
};

function setup(state: PlayerState) {
  const handlers: Record<string, (d?: { seekTime?: number }) => void> = {};
  const session: MediaSessionLike = {
    metadata: null,
    playbackState: "none",
    setActionHandler: (a, h) => void (h ? (handlers[a] = h as never) : delete handlers[a]),
    setPositionState: vi.fn(),
  };
  const api = { togglePlay: vi.fn(async () => {}), next: vi.fn(async () => {}), prev: vi.fn(async () => {}), seek: vi.fn(async () => {}) };
  const cur = { state };
  const mk = (init: Record<string, unknown>) => init as unknown as MediaMetadata;
  const sync = installMediaSession({ session, api, get: () => cur.state, now: () => 0, makeMetadata: mk });
  return { handlers, session, api, cur, sync };
}

test("media session mirrors the player state", () => {
  const { session, cur, sync } = setup(track);
  sync();
  expect(session.metadata).toMatchObject({ title: "Song", artist: "A, B", album: "Album", artwork: [{ src: "https://i/cover.jpg" }] });
  expect(session.playbackState).toBe("playing");
  expect(session.setPositionState).toHaveBeenCalledWith({ duration: 200, position: 5, playbackRate: 1 });
  cur.state = { ...track, playing: false };
  sync();
  expect(session.playbackState).toBe("paused");
  cur.state = emptyState();
  sync();
  expect(session.metadata).toBeNull();
  expect(session.playbackState).toBe("none");
  expect(metadataFor(emptyState())).toBeNull();
});

test("handlers call the player actions", () => {
  const { handlers, api, cur } = setup(track);
  handlers.pause();
  expect(api.togglePlay).toHaveBeenCalledTimes(1);
  handlers.play(); // already playing: no-op
  expect(api.togglePlay).toHaveBeenCalledTimes(1);
  cur.state = { ...track, playing: false };
  handlers.play();
  expect(api.togglePlay).toHaveBeenCalledTimes(2);
  handlers.nexttrack();
  handlers.previoustrack();
  handlers.seekto({ seekTime: 12.5 });
  expect(api.next).toHaveBeenCalled();
  expect(api.prev).toHaveBeenCalled();
  expect(api.seek).toHaveBeenCalledWith(12500);
});

test("handlers do nothing without a track", () => {
  const { handlers, api, cur } = setup(track);
  cur.state = emptyState();
  handlers.nexttrack();
  expect(api.next).not.toHaveBeenCalled();
});

test("position advances while playing and stays put while paused", () => {
  const api = { togglePlay: vi.fn(), next: vi.fn(), prev: vi.fn(), seek: vi.fn() };
  const run = (state: PlayerState) => {
    const session: MediaSessionLike = { metadata: null, playbackState: "none", setActionHandler: () => {}, setPositionState: vi.fn() };
    installMediaSession({ session, api, get: () => state, now: () => 4000, makeMetadata: (i) => i as unknown as MediaMetadata })();
    return session.setPositionState;
  };
  const stale = { ...track, positionMs: 5000, updatedAtMs: 1000 };
  expect(run({ ...stale, playing: true })).toHaveBeenLastCalledWith({ duration: 200, position: 8, playbackRate: 1 });
  expect(run({ ...stale, playing: false })).toHaveBeenLastCalledWith({ duration: 200, position: 5, playbackRate: 1 });
});
