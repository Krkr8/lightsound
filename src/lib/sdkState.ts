import { contextUri, isEpisode } from "../../core/models";
import type { PlayerState, RepeatMode } from "./ipc";

/** Spotify Web Playback SDK state, flattened (what the player page reports). */
export interface SdkState {
  stopped: boolean;
  paused: boolean;
  position: number;
  duration: number;
  shuffle: boolean;
  /** 0 off, 1 context, 2 track. */
  repeat_mode: number;
  /** URI of what it plays from, as Spotify gives it. */
  context: string | null;
  track: {
    uri: string;
    name: string;
    artists: { name: string; uri: string }[];
    album: { name: string; uri: string; images: { url: string; width?: number | null }[] } | null;
  } | null;
}

const REPEAT: RepeatMode[] = ["off", "context", "track"];

export function sdkStateToPlayerState(s: SdkState, nowMs: number, volume: number): PlayerState {
  const t = s.stopped ? null : s.track;
  if (!t) {
    return {
      trackUri: null, title: null, artists: [], album: null, albumUri: null, coverUrl: null, playing: false,
      positionMs: 0, durationMs: 0, volume, shuffle: false, repeat: "off", updatedAtMs: nowMs, device: null, contextUri: null,
    };
  }
  const album = t.album;
  let cover: { url: string; width?: number | null } | null = null;
  for (const i of album?.images ?? []) if (!cover || (i.width ?? 0) > (cover.width ?? 0)) cover = i;
  return {
    trackUri: t.uri,
    title: t.name,
    // A podcast has no page here, so nothing to link to.
    artists: t.artists.map((a) => ({ name: a.name, uri: isEpisode(t.uri) ? "" : a.uri })),
    album: album?.name ?? null,
    albumUri: (!isEpisode(t.uri) && album?.uri) || null,
    coverUrl: cover?.url ?? null,
    playing: !s.paused,
    positionMs: s.position,
    durationMs: s.duration,
    volume,
    shuffle: s.shuffle,
    repeat: REPEAT[s.repeat_mode] ?? "off",
    updatedAtMs: nowMs,
    device: null,
    contextUri: contextUri(s.context),
  };
}

/** Gain (0..1) for a volume slider value (0..65535): 50% is about -10 dB, 1.66 = 10 dB per halving. */
export function sliderGain(volume: number): number {
  return Math.round((volume / 65535) ** 1.66 * 10_000) / 10_000;
}

/** The SDK's own state object, flattened; null means playback stopped. */
export function flattenSdkState(raw: unknown): SdkState {
  const r = raw as {
    paused: boolean; position: number; duration: number; shuffle: boolean; repeat_mode: number;
    context?: { uri?: string | null } | null;
    track_window?: { current_track?: SdkState["track"] };
  } | null;
  if (!r) return { stopped: true, paused: true, position: 0, duration: 0, shuffle: false, repeat_mode: 0, context: null, track: null };
  const t = r.track_window?.current_track;
  return {
    stopped: false, paused: r.paused, position: r.position, duration: r.duration, shuffle: r.shuffle,
    repeat_mode: r.repeat_mode,
    context: r.context?.uri ?? null,
    track: t ? { uri: t.uri, name: t.name, artists: t.artists ?? [], album: t.album ?? null } : null,
  };
}
