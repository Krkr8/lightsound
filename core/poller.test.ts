import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Poller, nextPollDelay } from "./poller";
import type { PlayerState } from "./models";
import type { Runtime } from "./commands";

const base = { visible: true, localPlaying: false, burstUntil: 0, blockedUntil: null, now: 1000 };

describe("nextPollDelay", () => {
  it("45 s when visible and idle", () => expect(nextPollDelay(base)).toBe(45_000));
  it("60 s while this computer plays", () => expect(nextPollDelay({ ...base, localPlaying: true })).toBe(60_000));
  it("60 s while playing even when hidden", () => expect(nextPollDelay({ ...base, visible: false, localPlaying: true })).toBe(60_000));
  it("5 s during a burst", () => expect(nextPollDelay({ ...base, burstUntil: 1000 + 60_000, localPlaying: true })).toBe(5_000));
  it("a burst that has ended no longer counts", () => expect(nextPollDelay({ ...base, burstUntil: 1000 })).toBe(45_000));
  it("paused when hidden and idle", () => expect(nextPollDelay({ ...base, visible: false })).toBeNull());
  it("waits until blockedUntil when rate-limited", () => expect(nextPollDelay({ ...base, blockedUntil: 1000 + 600_000 })).toBe(600_000));
  it("stays paused when hidden, idle and rate-limited", () =>
    expect(nextPollDelay({ ...base, visible: false, blockedUntil: 99_999 })).toBeNull());
});

const blank = (o: Partial<PlayerState> = {}): PlayerState => ({
  trackUri: null, title: null, artists: [], album: null, albumUri: null, coverUrl: null, playing: false,
  positionMs: 0, durationMs: 0, volume: 0, shuffle: false, repeat: "off", updatedAtMs: 0, device: null, contextUri: null, ...o,
});
const cp = (id: string, active = true) => ({
  device: { id, name: "Phone", type: "smartphone", is_active: active, volume_percent: 50 },
  is_playing: true, progress_ms: 5, shuffle_state: false, repeat_state: "off", item: null,
});

function setup(blocked: () => number | null = () => null) {
  const rt: Runtime = { engineDeviceId: "me", remoteActive: false, lastState: null, localState: null };
  const events: [string, unknown][] = [];
  const current = vi.fn(async (_o?: unknown): Promise<ReturnType<typeof cp> | null> => null);
  const p = new Poller({
    api: { currentPlayback: current as never },
    runtime: rt,
    emit: (e, s) => void events.push([e, s]),
    budget: { get blockedUntil() { return blocked(); } },
  });
  return { p, rt, events, current };
}

describe("Poller", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_000_000); });
  afterEach(() => vi.useRealTimers());

  it("polls every 45 s when visible and idle, as automatic calls", async () => {
    const { p, current } = setup();
    p.start();
    await vi.advanceTimersByTimeAsync(44_000);
    expect(current).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(current).toHaveBeenCalledTimes(1);
    expect(current).toHaveBeenCalledWith({ automatic: true });
    await vi.advanceTimersByTimeAsync(45_000);
    expect(current).toHaveBeenCalledTimes(2);
    p.stop();
  });

  it("does not poll while hidden and idle, and resumes when shown", async () => {
    const { p, current } = setup();
    p.setVisible(false);
    p.start();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(current).not.toHaveBeenCalled();
    p.setVisible(true); // overdue, so it polls right away
    await vi.advanceTimersByTimeAsync(1_000);
    expect(current).toHaveBeenCalledTimes(1);
    p.stop();
  });

  it("repeated setVisible(true) does not postpone the next poll", async () => {
    const { p, current } = setup();
    p.start();
    for (let i = 0; i < 8; i++) {
      await vi.advanceTimersByTimeAsync(5_000);
      p.setVisible(true);
    }
    expect(current).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(current).toHaveBeenCalledTimes(1);
    p.stop();
  });

  it("next poll is timed from the last poll", async () => {
    const { p, current } = setup();
    p.start();
    await vi.advanceTimersByTimeAsync(45_000);
    expect(current).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30_000);
    p.setVisible(false);
    p.setVisible(true);
    p.setLocalPlaying(true); // 60 s interval: due 30 s from now, not 60
    await vi.advanceTimersByTimeAsync(29_000);
    expect(current).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(current).toHaveBeenCalledTimes(2);
    p.stop();
  });

  it("repeated pokes make one early poll", async () => {
    const { p, current } = setup();
    p.start();
    p.poke(); p.poke(); p.poke();
    await vi.advanceTimersByTimeAsync(500);
    expect(current).toHaveBeenCalledTimes(1);
    p.poke();
    await vi.advanceTimersByTimeAsync(500);
    expect(current).toHaveBeenCalledTimes(1);
    p.stop();
  });

  it("a poke within 2 s of the last early poll is delayed, not dropped", async () => {
    const { p, current } = setup();
    p.start();
    p.poke();
    await vi.advanceTimersByTimeAsync(1_000);
    p.poke();
    p.poke();
    await vi.advanceTimersByTimeAsync(1_300);
    expect(current).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(current).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(current).toHaveBeenCalledTimes(2);
    p.stop();
  });

  it("one command: an early poll 0.4 s after it is done", async () => {
    const { p, current } = setup();
    p.start();
    const sent = p.sending();
    await vi.advanceTimersByTimeAsync(900);
    sent();
    await vi.advanceTimersByTimeAsync(390);
    expect(current).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20);
    expect(current).toHaveBeenCalledTimes(1);
    p.stop();
  });

  it("two quick commands: one early poll, 1.5 s after the last one is done (Spotify lags behind)", async () => {
    const { p, current } = setup();
    p.start();
    const first = p.sending();
    await vi.advanceTimersByTimeAsync(400);
    const second = p.sending();
    await vi.advanceTimersByTimeAsync(500);
    first();
    await vi.advanceTimersByTimeAsync(700); // the second is still on its way
    expect(current).not.toHaveBeenCalled();
    second();
    await vi.advanceTimersByTimeAsync(1_400);
    expect(current).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(current).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(current).toHaveBeenCalledTimes(1);
    const later = p.sending(); // a single command again
    later();
    await vi.advanceTimersByTimeAsync(450);
    expect(current).toHaveBeenCalledTimes(2);
    p.stop();
  });

  it("a poll that answers while a command is on its way is not shown", async () => {
    const { p, current, events } = setup();
    let answer: (v: ReturnType<typeof cp>) => void = () => {};
    current.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    p.start();
    await vi.advanceTimersByTimeAsync(45_000);
    const sent = p.sending();
    answer(cp("phone"));
    await vi.advanceTimersByTimeAsync(0);
    expect(events).toEqual([]);
    current.mockResolvedValue(cp("phone"));
    sent();
    await vi.advanceTimersByTimeAsync(450);
    expect(events).toHaveLength(1);
    p.stop();
  });

  it("looks once more when a new song was asked for and the old one is still reported", async () => {
    const { p, rt, current } = setup();
    const song = (id: string) => ({ ...cp("phone"), item: { type: "track", id, name: id, uri: id, duration_ms: 900_000 } }) as never;
    rt.remoteActive = true;
    rt.lastState = blank({ trackUri: "old", device: "Phone" });
    current.mockResolvedValue(song("old"));
    p.start();
    p.sending(true)();
    await vi.advanceTimersByTimeAsync(450);
    expect(current).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(current).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(20_000); // "previous" may have restarted the same song: no third look
    expect(current).toHaveBeenCalledTimes(2);
    current.mockResolvedValue(song("new"));
    p.sending(true)();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(current).toHaveBeenCalledTimes(3);
    p.sending()(); // pause, volume…: the song stays
    await vi.advanceTimersByTimeAsync(20_000);
    expect(current).toHaveBeenCalledTimes(4);
    p.stop();
  });

  it("a command that never finishes doesn't hold the early poll forever", async () => {
    const { p, current } = setup();
    p.start();
    p.sending();
    p.sending()();
    await vi.advanceTimersByTimeAsync(11_000);
    expect(current).toHaveBeenCalledTimes(1);
    p.stop();
  });

  it("a poll that was running when a command went out is not shown, and is repeated", async () => {
    const { p, current, events } = setup();
    let answer: (v: ReturnType<typeof cp>) => void = () => {};
    current.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    p.start();
    await vi.advanceTimersByTimeAsync(45_000);
    p.poke();
    await vi.advanceTimersByTimeAsync(1_000); // the poke comes due while the poll still runs
    expect(current).toHaveBeenCalledTimes(1);
    answer(cp("phone"));
    await vi.advanceTimersByTimeAsync(0);
    expect(events).toEqual([]);
    current.mockResolvedValue(cp("phone"));
    await vi.advanceTimersByTimeAsync(500);
    expect(current).toHaveBeenCalledTimes(2);
    expect(events).toHaveLength(1);
    p.stop();
  });

  it("burst polls every 5 s for 60 s", async () => {
    const { p, current } = setup();
    p.start();
    p.burst();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(current).toHaveBeenCalledTimes(12);
    p.stop();
  });

  it("poller pauses while rate-limited", async () => {
    let until: number | null = 1_000_000 + 300_000;
    const { p, current } = setup(() => until);
    p.start();
    await vi.advanceTimersByTimeAsync(299_000);
    expect(current).not.toHaveBeenCalled();
    until = null;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(current).toHaveBeenCalledTimes(1);
    p.stop();
  });

  it("remote device state replaces local state, and local returns when remote stops", async () => {
    const { p, rt, events, current } = setup();
    rt.localState = blank({ title: "Mine", volume: 100 });
    rt.lastState = rt.localState;
    p.burst();
    p.start();
    current.mockResolvedValueOnce(cp("phone"));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(rt.remoteActive).toBe(true);
    expect((events.at(-1)![1] as PlayerState).device).toBe("Phone");
    current.mockResolvedValueOnce(null);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(rt.remoteActive).toBe(false);
    expect(events.at(-1)).toEqual(["player-state", rt.localState]);
    p.stop();
  });

  it("this computer's own device is not remote", async () => {
    const { p, rt, events, current } = setup();
    p.burst();
    p.start();
    current.mockResolvedValue(cp("me"));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(rt.remoteActive).toBe(false);
    expect(events).toEqual([]);
    p.stop();
  });

  it("looks for the next song when another device's song ends, once per song", async () => {
    const { p, rt, current } = setup();
    const song = (id: string, progress: number) => ({
      ...cp("phone"), progress_ms: progress, item: { type: "track", id, name: id, uri: `spotify:track:${id}`, duration_ms: 200_000 },
    });
    current.mockResolvedValue(song("a", 180_000) as never);
    p.start();
    await vi.advanceTimersByTimeAsync(45_000); // 20 s of "a" left
    current.mockResolvedValue(song("b", 1_000) as never);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(rt.lastState?.trackUri).toBe("spotify:track:a");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(rt.lastState?.trackUri).toBe("spotify:track:b");
    expect(current).toHaveBeenCalledTimes(2);
    // "c" seems stuck at its end: one early poll, then the usual 45 s.
    current.mockResolvedValue(song("c", 200_000) as never);
    await vi.advanceTimersByTimeAsync(45_000 + 1_000);
    expect(current).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(44_000);
    expect(current).toHaveBeenCalledTimes(4);
    p.stop();
  });
  it("doesn't poll for a song's end while hidden or paused", async () => {
    for (const hide of [true, false]) {
      const { p, rt, current } = setup();
      p.setVisible(!hide);
      p.start();
      rt.remoteActive = true;
      rt.lastState = blank({ trackUri: "a", playing: hide, positionMs: 0, durationMs: 5_000, updatedAtMs: Date.now() });
      p.setLocalPlaying(true); // schedules again
      await vi.advanceTimersByTimeAsync(40_000);
      expect(current).not.toHaveBeenCalled();
      p.stop();
    }
  });

  it("a failed poll is ignored", async () => {
    const { p, current } = setup();
    p.burst();
    p.start();
    current.mockRejectedValue(new Error("x"));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(current).toHaveBeenCalledTimes(2);
    p.stop();
  });
});
