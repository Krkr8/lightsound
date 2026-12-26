import { describe, expect, it } from "vitest";
import { sdkStateToPlayerState, sliderGain, type SdkState } from "./sdkState";

function state(paused: boolean, repeat_mode: number): SdkState {
  return {
    stopped: false,
    paused,
    position: 1500,
    duration: 200_000,
    shuffle: true,
    repeat_mode,
    context: "spotify:playlist:pl",
    track: {
      uri: "spotify:track:t1",
      name: "Harbor Lights",
      artists: [{ name: "Marlow Fen", uri: "spotify:artist:a1" }],
      album: {
        name: "Low Tide Radio",
        uri: "spotify:album:al1",
        images: [{ url: "small", width: 64 }, { url: "big", width: 640 }],
      },
    },
  };
}

describe("sdkStateToPlayerState", () => {
  it("an episode links to nothing", () => {
    const s = state(false, 0);
    Object.assign(s.track!, { uri: "spotify:episode:e", artists: [{ name: "The Quiet Room", uri: "spotify:show:s" }], album: { name: "The Quiet Room", uri: "spotify:show:s", images: [] } });
    expect(sdkStateToPlayerState(s, 0, 0)).toMatchObject({ artists: [{ name: "The Quiet Room", uri: "" }], albumUri: null });
  });
  it("maps track and playback", () => {
    const s = sdkStateToPlayerState(state(false, 0), 42, 1000);
    expect(s.playing).toBe(true);
    expect(s.trackUri).toBe("spotify:track:t1");
    expect(s.title).toBe("Harbor Lights");
    expect(s.artists[0].name).toBe("Marlow Fen");
    expect(s.album).toBe("Low Tide Radio");
    expect(s.albumUri).toBe("spotify:album:al1");
    expect(s.coverUrl).toBe("big");
    expect([s.positionMs, s.durationMs, s.updatedAtMs, s.volume]).toEqual([1500, 200_000, 42, 1000]);
    expect(s.shuffle).toBe(true);
    expect(s.device).toBeNull();
  });

  it("maps repeat modes and pause", () => {
    expect(sdkStateToPlayerState(state(true, 1), 0, 0).repeat).toBe("context");
    expect(sdkStateToPlayerState(state(true, 2), 0, 0).repeat).toBe("track");
    expect(sdkStateToPlayerState(state(true, 0), 0, 0).playing).toBe(false);
  });

  it("a stopped state is empty but keeps the volume", () => {
    const s = sdkStateToPlayerState({ stopped: true, paused: true, position: 0, duration: 0, shuffle: false, repeat_mode: 0, context: null, track: null }, 5, 777);
    expect(s.trackUri).toBeNull();
    expect(s.playing).toBe(false);
    expect(s.volume).toBe(777);
  });
});

describe("sliderGain", () => {
  it("half slider is about -10 dB", () => {
    const g = sliderGain(32767);
    expect(g).toBeGreaterThanOrEqual(0.3);
    expect(g).toBeLessThanOrEqual(0.33);
    expect(Math.abs(20 * Math.log10(g) + 10)).toBeLessThan(0.5);
  });

  it("ends are fixed and the curve rises", () => {
    expect(sliderGain(0)).toBe(0);
    expect(sliderGain(65535)).toBe(1);
    const samples = Array.from({ length: 11 }, (_, i) => sliderGain(i * 6553));
    for (let i = 1; i < samples.length; i++) expect(samples[i]).toBeGreaterThan(samples[i - 1]);
  });
});
