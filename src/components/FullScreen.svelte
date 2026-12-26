<script lang="ts">
  import { Minimize2, Play, Pause, SkipBack, SkipForward, Shuffle, Repeat, Repeat1 } from "@lucide/svelte";
  import { api, type RepeatMode } from "../lib/ipc";
  import { player } from "../lib/player.svelte";
  import { formatDuration } from "../lib/format";
  import { notify } from "../lib/notify.svelte";
  import { imageFor } from "../lib/format";
  import Slider from "./Slider.svelte";
  import { onMount } from "svelte";
  import { setFullscreen } from "../lib/transport";
  import { sayPosition, seekTo } from "../lib/playback";

  /** Spotify's full-screen "Now playing": big cover, title, controls. Esc or the button leaves it. */
  let { onclose }: { onclose: () => void } = $props();

  const s = $derived(player.state);
  const run = (p: Promise<unknown>) => p.catch((e) => notify.show(String(e)));
  const nextRepeat: Record<RepeatMode, RepeatMode> = { off: "context", context: "track", track: "off" };

  /** The window goes full screen with the view and comes back when it closes. */
  onMount(() => {
    const setFull = (on: boolean) => setFullscreen(on).catch(() => {});
    try { setFull(true); } catch { /* no backend */ }
    return () => { try { setFull(false); } catch { /* same */ } };
  });
</script>

<svelte:window onkeydown={(e) => { if (e.key === "Escape") onclose(); }} />

<div class="full" role="dialog" aria-label="Full screen">
  {#if s.coverUrl}<img class="bg" src={s.coverUrl} alt="" />{/if}
  <div class="info">
    {#if s.coverUrl}<img class="cover" src={s.coverUrl} alt="" />{/if}
    <div>
      <h1>{s.title ?? ""}</h1>
      <p>{s.artists.map((a) => a.name).join(", ")}</p>
    </div>
  </div>
  <div class="controls">
    <div class="progress">
      <span>{formatDuration(player.position)}</span>
      <Slider value={player.position} max={s.durationMs} label="Change progress" says={sayPosition} oncommit={seekTo} />
      <span>{formatDuration(s.durationMs)}</span>
    </div>
    <div class="buttons">
      <button class:on={s.shuffle} aria-label="Shuffle" onclick={() => run(api.setShuffle(!s.shuffle))}><Shuffle size={24} /></button>
      <button aria-label="Previous" onclick={() => run(api.prev())}><SkipBack size={28} fill="currentColor" /></button>
      <button class="play" aria-label={s.playing ? "Pause" : "Play"} onclick={() => run(api.togglePlay())}>
        {#if s.playing}<Pause size={28} fill="currentColor" />{:else}<Play size={28} fill="currentColor" />{/if}
      </button>
      <button aria-label="Next" onclick={() => run(api.next())}><SkipForward size={28} fill="currentColor" /></button>
      <button class:on={s.repeat !== "off"} aria-label="Repeat" onclick={() => run(api.setRepeat(nextRepeat[s.repeat]))}>
        {#if s.repeat === "track"}<Repeat1 size={24} />{:else}<Repeat size={24} />{/if}
      </button>
    </div>
    <button class="exit" aria-label="Exit full screen" onclick={onclose}><Minimize2 size={24} /></button>
  </div>
</div>

<style>
  .full {
    position: fixed; inset: 0; z-index: 100; overflow: hidden;
    display: grid; grid-template-rows: 1fr auto; padding: var(--sp-64);
    background: #000; color: var(--text);
  }
  .bg { position: absolute; inset: -10%; width: 120%; height: 120%; object-fit: cover; filter: blur(80px) brightness(0.45); }
  .info, .controls { position: relative; }
  .info { align-self: end; display: flex; align-items: flex-end; gap: var(--sp-32); padding-bottom: var(--sp-48); }
  .cover { width: min(360px, 40vh); height: min(360px, 40vh); border-radius: var(--radius-sm); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5); }
  h1 { margin: 0 0 var(--sp-8); font-size: var(--fs-3xl); line-height: var(--lh-3xl); font-weight: var(--fw-black); }
  p { margin: 0; font-size: var(--fs-lg); line-height: var(--lh-lg); color: var(--text-2); }
  .progress { display: flex; align-items: center; gap: var(--sp-8); font-size: var(--fs-xs); color: var(--text-2); }
  .buttons { display: flex; justify-content: center; align-items: center; gap: var(--sp-24); margin-top: var(--sp-16); }
  .buttons button { color: var(--text-2); display: grid; place-items: center; }
  .buttons button:hover { color: var(--text); }
  .buttons .on { color: var(--accent); }
  .play { width: 64px; height: 64px; border-radius: 50%; background: var(--text); color: #000 !important; }
  .exit { position: absolute; right: 0; bottom: 12px; color: var(--text-2); }
  .exit:hover { color: var(--text); }
</style>
