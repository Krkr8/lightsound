<script lang="ts">
  import { MicVocal, Minimize2, Play, Pause, SkipBack, SkipForward, Shuffle, Repeat, Repeat1 } from "@lucide/svelte";
  import { api, type RepeatMode } from "../lib/ipc";
  import { player } from "../lib/player.svelte";
  import { formatDuration } from "../lib/format";
  import { notify } from "../lib/notify.svelte";
  import { likes } from "../lib/likes.svelte";
  import { ui } from "../lib/ui.svelte";
  import { saveLabel, toggleLikedSong } from "../lib/actions";
  import LyricsView from "./LyricsView.svelte";
  import SavedIcon from "./SavedIcon.svelte";
  import Slider from "./Slider.svelte";
  import Volume from "./Volume.svelte";
  import { onMount } from "svelte";
  import { setFullscreen } from "../lib/transport";
  import { sayPosition, seekTo } from "../lib/playback";

  /** Spotify's full-screen "Now playing": big cover, title, controls. Esc or the button leaves it. */
  let { onclose }: { onclose: () => void } = $props();

  const s = $derived(player.state);
  const liked = $derived(s.trackUri ? likes.has(s.trackUri) : false);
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

<div class="full" class:lyrics={ui.fullLyrics} role="dialog" aria-label="Full screen">
  {#if s.coverUrl}<img class="bg" src={s.coverUrl} alt="" />{/if}
  <div class="top">
    <div class="info">
      {#if s.coverUrl}<img class="cover" src={s.coverUrl} alt="" />{/if}
      <div class="text">
        <h1>{s.title ?? ""}</h1>
        <p>{s.artists.map((a) => a.name).join(", ")}</p>
      </div>
      {#if s.trackUri}
        <button class="like" aria-label={liked ? "Remove from your library" : saveLabel(s.trackUri, false)} onclick={() => toggleLikedSong(s.trackUri!)}>
          <SavedIcon saved={liked} size={28} />
        </button>
      {/if}
    </div>
    {#if ui.fullLyrics}<div class="words"><LyricsView over /></div>{/if}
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
    <div class="side">
      <button class:on={ui.fullLyrics} aria-label="Lyrics" aria-pressed={ui.fullLyrics} onclick={() => (ui.fullLyrics = !ui.fullLyrics)}><MicVocal size={24} /></button>
      <Volume size={24} />
      <button aria-label="Exit full screen" onclick={onclose}><Minimize2 size={24} /></button>
    </div>
  </div>
</div>

<style>
  .full {
    position: fixed; inset: 0; z-index: 100; overflow: hidden;
    display: grid; grid-template-rows: minmax(0, 1fr) auto; gap: var(--sp-48); padding: var(--sp-64);
    background: #000; color: var(--text);
  }
  .bg { position: absolute; inset: -10%; width: 120%; height: 120%; object-fit: cover; filter: blur(80px) brightness(0.45); }
  .top, .controls { position: relative; min-width: 0; }
  .top { display: flex; align-items: flex-end; gap: var(--sp-64); min-height: 0; }
  .info { display: flex; align-items: flex-end; gap: var(--sp-32); min-width: 0; }
  .text { min-width: 0; }
  .cover { flex: none; width: min(360px, 40vh); height: min(360px, 40vh); border-radius: var(--radius-sm); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5); }
  h1 { margin: 0 0 var(--sp-8); font-size: var(--fs-3xl); line-height: var(--lh-3xl); font-weight: var(--fw-black); }
  p { margin: 0; font-size: var(--fs-lg); line-height: var(--lh-lg); color: var(--text-2); }
  .like { flex: none; padding: var(--sp-8); color: var(--text-2); }
  .like:hover { color: var(--text); }
  /* With lyrics, the song moves into a column on the left. */
  .lyrics .info { flex: 0 0 min(360px, 40vh); flex-wrap: wrap; align-items: center; gap: var(--sp-16); }
  .lyrics .text { flex: 1; }
  .lyrics h1 { font-size: var(--fs-2xl); line-height: var(--lh-2xl); overflow-wrap: anywhere; }
  .words {
    flex: 1; min-width: 0; align-self: stretch;
    mask-image: linear-gradient(transparent, #000 48px, #000 calc(100% - 48px), transparent);
  }
  .progress { display: flex; align-items: center; gap: var(--sp-8); font-size: var(--fs-xs); color: var(--text-2); }
  .buttons { display: flex; justify-content: center; align-items: center; gap: var(--sp-24); margin-top: var(--sp-16); }
  .buttons button { color: var(--text-2); display: grid; place-items: center; }
  .buttons button:hover { color: var(--text); }
  .buttons .on { color: var(--accent); }
  .play { width: 64px; height: 64px; border-radius: 50%; background: var(--text); color: #000 !important; }
  .side { position: absolute; right: 0; bottom: 12px; display: flex; align-items: center; gap: var(--sp-16); }
  .side > button { display: grid; place-items: center; color: var(--text-2); }
  .side > button:hover { color: var(--text); }
  .side > .on { color: var(--accent); }
</style>
