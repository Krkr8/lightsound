import { api } from "./ipc";
import { notify } from "./notify.svelte";
import type { PlayerState } from "./ipc";
import { player, positionAt } from "./player.svelte";
import { spokenTime } from "./format";
import { throttleLatest } from "./volumeWheel";

export const MAX_VOL = 65535;
/** The two sliders in words, for screen readers. */
export const sayVolume = (v: number): string => `${Math.round((v / MAX_VOL) * 100)} percent`;
export const sayPosition = (ms: number): string => `${spokenTime(ms)} of ${spokenTime(player.state.durationMs)}`;
/** Another device is controlled through the Web API, where every call counts against the quota. */
const interval = (here: number) => () => (player.state.device ? 500 : here);
/** A seek this recent may not have reached the player yet, so the next step builds on it. */
const SEEK_SETTLE_MS = 1000;

/** The volume before the current run of changes; null when the last one has arrived. */
let volumeBefore: number | null = null;
const sendVolume = throttleLatest((v: number) => {
  api.setVolume(v).then(
    () => { if (player.state.volume === v) volumeBefore = null; },
    (e) => {
      notify.error(e);
      if (volumeBefore !== null && player.state.volume === v) player.state = { ...player.state, volume: volumeBefore };
      volumeBefore = null;
    },
  );
}, interval(100));

/** Sets the volume: the slider moves at once, the player follows at most ten times a second. */
export function changeVolume(volume: number): void {
  const v = Math.round(Math.min(MAX_VOL, Math.max(0, volume)));
  if (v === player.state.volume) return;
  volumeBefore ??= player.state.volume;
  player.state = { ...player.state, volume: v };
  sendVolume(v);
}

let lastSeek = { uri: null as string | null, to: 0, at: -Infinity };
const sendSeek = throttleLatest((ms: number) => void api.seek(ms).catch(notify.error), interval(200));

/** Moves to a position: the bar and the lyrics follow at once. */
export function seekTo(ms: number): void {
  const s = player.state;
  if (!s.trackUri) return;
  const to = Math.max(0, s.durationMs > 0 ? Math.min(s.durationMs, ms) : ms);
  const now = Date.now();
  lastSeek = { uri: s.trackUri, to, at: now };
  player.now = now;
  player.state = { ...s, positionMs: to, updatedAtMs: now };
  sendSeek(to);
}

/** Moves forward or back; quick presses add up. */
export function seekBy(delta: number): void {
  const recent = lastSeek.uri === player.state.trackUri && Date.now() - lastSeek.at < SEEK_SETTLE_MS;
  seekTo((recent ? lastSeek.to : positionAt(player.state, Date.now())) + delta);
}

/**
 * Shows what the player reports. Right after a seek a report can still be about the moment before
 * it: then the bar keeps the new position, unless nothing newer arrives within a second.
 */
export function showState(s: PlayerState): void {
  const now = Date.now();
  const left = lastSeek.at + SEEK_SETTLE_MS - now;
  const expected = lastSeek.to + (s.playing ? now - lastSeek.at : 0);
  if (s.trackUri !== lastSeek.uri || left <= 0 || Math.abs(positionAt(s, now) - expected) < SEEK_SETTLE_MS) {
    player.state = s;
    return;
  }
  player.state = { ...s, positionMs: expected, updatedAtMs: now };
  const shown = player.state;
  setTimeout(() => { if (player.state === shown) player.state = s; }, left);
}
