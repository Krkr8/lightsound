<script lang="ts">
  import {
    Shuffle, SkipBack, Play, Pause, SkipForward, Repeat, Repeat1,
    Volume, Volume1, Volume2, VolumeX, ListMusic, Maximize2, MonitorSpeaker, MicVocal,
  } from "@lucide/svelte";
  import { untrack } from "svelte";
  import { api, type RepeatMode } from "../lib/ipc";
  import { player } from "../lib/player.svelte";
  import { formatDuration } from "../lib/format";
  import { notify } from "../lib/notify.svelte";
  import { ui } from "../lib/ui.svelte";
  import { addOrSave, goToUri, nowPlayingSong, openSongMenu } from "../lib/actions";
  import { router } from "../lib/router.svelte";
  import { likes } from "../lib/likes.svelte";
  import Cover from "./Cover.svelte";
  import SavedIcon from "./SavedIcon.svelte";
  import Slider from "./Slider.svelte";
  import ArtistLinks from "./ArtistLinks.svelte";
  import FullScreen from "./FullScreen.svelte";
  import { controlsBlocked, engine } from "../lib/engine.svelte";
  import { WheelSteps, stepVolume } from "../lib/volumeWheel";
  import { changeVolume, MAX_VOL, sayPosition, sayVolume, seekTo } from "../lib/playback";

  const onerror = notify.show;
  const s = $derived(player.state);
  const blocked = $derived(controlsBlocked(engine.status, s.device));
  const off = $derived(!s.trackUri || blocked);
  // A player that is down never looks like it is playing.
  const playing = $derived(s.playing && !blocked);
  const position = $derived(blocked ? Math.min(s.positionMs, s.durationMs) : player.position);
  const linePct = $derived(s.durationMs > 0 ? Math.min(100, Math.max(0, (position / s.durationMs) * 100)) : 0);

  const liked = $derived(s.trackUri ? likes.has(s.trackUri) : false);
  // Re-run only when the song on screen changes (a derived primitive; the state object changes on every event).
  const trackUri = $derived(player.shown.trackUri);
  $effect(() => {
    const uri = trackUri;
    untrack(() => { if (uri) likes.ensure([uri]); });
  });
  let lastVolume = $state(MAX_VOL / 2);
  let full = $state(false);

  const run = (p: Promise<unknown>) => p.catch((e) => onerror(String(e)));
  const nextRepeat: Record<RepeatMode, RepeatMode> = { off: "context", context: "track", track: "off" };
  const repeatLabel: Record<RepeatMode, string> = { off: "Enable repeat", context: "Enable repeat one", track: "Disable repeat" };

  function toggleLyrics() {
    if (router.current.name !== "lyrics") router.go({ name: "lyrics" });
    else if (router.canBack) router.back();
    else router.replace({ name: "home" });
  }

  // Scroll wheel over the speaker button or the slider: 5 % per notch.
  let volumeArea = $state<HTMLDivElement | null>(null);
  $effect(() => {
    const el = volumeArea;
    if (!el) return;
    const steps = new WheelSteps();
    const onWheel = (e: WheelEvent) => {
      e.preventDefault(); // don't scroll the page behind
      const n = steps.push(e);
      if (!n) return;
      changeVolume(stepVolume(player.state.volume, n, MAX_VOL));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  function toggleMute() {
    if (s.volume > 0) {
      lastVolume = s.volume;
      changeVolume(0);
    } else {
      changeVolume(lastVolume || MAX_VOL / 2);
    }
  }
</script>

<footer data-region="player-bar">
  <div class="line" aria-hidden="true" style:width="{linePct}%"></div>
  <div class="now" data-region="player-widget" role="presentation" oncontextmenu={(e) => openSongMenu(e, nowPlayingSong(s))}>
    {#if s.trackUri}
      <button class="cover" class:on={ui.rightOpen && ui.rightTab === "playing"} aria-label="Now playing view"
        onclick={() => ui.togglePanel("playing")}>
        <Cover src={s.coverUrl} size={56} radius={0} region="player-cover" />
      </button>
      <div class="text">
        <div class="title ellipsis" data-region="player-title:text">
          {#if s.albumUri}<button class="link" onclick={() => goToUri(s.albumUri)}>{s.title}</button>{:else}{s.title}{/if}
        </div>
        <div class="artists ellipsis" data-region="player-artist:text"><ArtistLinks artists={s.artists} /></div>
      </div>
      <button class="icon heart" class:liked aria-label={liked ? "Add to playlist" : "Add to Liked Songs"}
        data-region="player-add" onclick={(e) => s.trackUri && addOrSave(s.trackUri, e.currentTarget)}>
        <SavedIcon saved={liked} />
      </button>
    {/if}
  </div>

  <div class="center" data-region="player-controls">
    <div class="buttons">
      <button class="icon" class:on={s.shuffle} aria-label={s.shuffle ? "Disable shuffle" : "Enable shuffle"}
        data-region="player-shuffle" disabled={off} onclick={() => run(api.setShuffle(!s.shuffle))}>
        <Shuffle size={16} />
      </button>
      <button class="icon" aria-label="Previous" data-region="player-prev" disabled={off} onclick={() => run(api.prev())}>
        <SkipBack size={16} fill="currentColor" />
      </button>
      <button class="play" aria-label={playing ? "Pause" : "Play"} data-region="player-playpause" disabled={off} onclick={() => run(api.togglePlay())}>
        {#if playing}<Pause size={16} fill="currentColor" />{:else}<Play size={16} fill="currentColor" />{/if}
      </button>
      <button class="icon" aria-label="Next" data-region="player-next" disabled={off} onclick={() => run(api.next())}>
        <SkipForward size={16} fill="currentColor" />
      </button>
      <button class="icon" class:on={s.repeat !== "off"} aria-label={repeatLabel[s.repeat]}
        data-region="player-repeat" disabled={off} onclick={() => run(api.setRepeat(nextRepeat[s.repeat]))}>
        {#if s.repeat === "track"}<Repeat1 size={16} />{:else}<Repeat size={16} />{/if}
      </button>
    </div>
    <div class="progress">
      <span class="time pos" data-region="player-position:text">{formatDuration(position)}</span>
      <div class="bar" data-region="player-progress">
        <Slider value={position} max={s.durationMs} label="Change progress" says={sayPosition} disabled={blocked}
          oncommit={seekTo} />
      </div>
      <span class="time" data-region="player-duration:text">{formatDuration(s.durationMs)}</span>
    </div>
  </div>

  <div class="right">
    <button class="icon side" class:on={router.current.name === "lyrics"} aria-label="Lyrics" disabled={!s.trackUri}
      data-region="player-lyrics" onclick={toggleLyrics}>
      <MicVocal size={16} />
    </button>
    <button class="icon side" class:on={ui.rightOpen && ui.rightTab === "queue"} aria-label="Queue"
      data-region="player-queue" onclick={() => ui.togglePanel("queue")}>
      <ListMusic size={16} />
    </button>
    <button class="icon side" class:on={ui.rightOpen && ui.rightTab === "devices"} aria-label="Connect to a device"
      data-region="player-devices" onclick={() => ui.togglePanel("devices")}>
      <MonitorSpeaker size={16} />
    </button>
    <div class="volume" data-region="player-volume" bind:this={volumeArea}>
      <button class="icon mute" aria-label={s.volume === 0 ? "Unmute" : "Mute"} data-region="player-mute" onclick={toggleMute}>
        {#if s.volume === 0}<VolumeX size={16} />{:else if s.volume < MAX_VOL / 3}<Volume size={16} />{:else if s.volume < (MAX_VOL * 2) / 3}<Volume1 size={16} />{:else}<Volume2 size={16} />{/if}
      </button>
      <!-- While dragging, this computer's volume follows; another device gets only the final one. -->
      <div class="vol"><Slider value={s.volume} max={MAX_VOL} label="Volume" says={sayVolume} knob oncommit={changeVolume}
        oninput={(v) => { if (!s.device) changeVolume(v); }} /></div>
    </div>
    <button class="icon side full-btn" aria-label="Enter Full screen" disabled={!s.trackUri} onclick={() => (full = true)}>
      <Maximize2 size={16} />
    </button>
  </div>
</footer>

{#if full}<FullScreen onclose={() => (full = false)} />{/if}

<style>
  /* Measured: 30% / 40% / 30% columns; cover 56 px; controls 32 px with 16 px icons;
     progress row 16.5 px with 50 px times; right buttons back to back, volume 93 px. */
  footer {
    grid-area: player;
    position: relative;
    display: grid;
    grid-template-columns: 30% 40% 30%;
    align-items: center;
    height: var(--player-h);
    background: var(--panel);
    border-radius: var(--radius);
    overflow: clip;
  }
  /* The reference's thin navy line along the top edge: how far into the song we are. */
  .line { position: absolute; top: 0; left: 0; height: 3px; background: var(--progress); pointer-events: none; }
  .now { display: flex; align-items: center; min-width: 0; margin-left: var(--sp-8); }
  .cover { flex: none; border-radius: var(--radius-sm); overflow: hidden; margin-right: var(--sp-16); }
  .text { min-width: 0; }
  .title { font-size: var(--fs-sm); line-height: 23px; font-weight: var(--fw-medium); }
  .artists { font-size: var(--fs-xs); line-height: var(--lh-xs); color: var(--text-2); }
  .link { font-size: inherit; line-height: var(--lh-sm); max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
  .link:hover { text-decoration: underline; }

  .center { display: flex; flex-direction: column; align-items: center; gap: var(--sp-8); }
  .buttons { display: flex; align-items: center; gap: var(--sp-8); }
  .buttons .play { margin: 0 var(--sp-8); }
  .icon {
    position: relative; display: grid; place-items: center;
    width: 32px; height: 32px; padding: 8px; border-radius: var(--radius-pill); color: var(--text-2);
  }
  .icon:hover:not(:disabled) { color: var(--text); }
  .icon:disabled { opacity: 0.3; }
  .side { color: rgba(255, 255, 255, 0.7); }
  .on { color: var(--accent); }
  .on:hover:not(:disabled) { color: var(--accent-hover); }
  .icon.on::after {
    content: ""; position: absolute; bottom: 0; left: 50%; width: 4px; height: 4px;
    margin-left: -2px; border-radius: 50%; background: currentColor;
  }
  .play {
    width: 32px; height: 32px; border-radius: var(--radius-pill); display: grid; place-items: center;
    background: var(--text); color: #000;
    transition: transform var(--dur-fast) var(--ease);
  }
  .play:hover:not(:disabled) { transform: scale(var(--hover-scale)); }
  .play:disabled { opacity: 0.3; }
  .progress { display: flex; align-items: center; gap: var(--sp-8); width: 100%; height: var(--lh-xs); }
  .bar { flex: 1; display: flex; align-items: center; height: 12px; }
  .time {
    width: 50px; flex: none; font-size: var(--fs-xs); line-height: var(--lh-xs); color: var(--text-2);
    font-variant-numeric: tabular-nums;
  }
  .time.pos { text-align: right; }
  .right { display: flex; align-items: center; justify-content: flex-end; }
  .volume { display: flex; align-items: center; width: 125px; }
  .vol { width: 93px; display: flex; align-items: center; height: 12px; }
  .full-btn { margin-left: var(--sp-8); }
  .icon.heart { flex: none; width: 16px; padding: 8px 0; gap: var(--sp-8); margin-left: 22px; }
  .mute { border-radius: 50%; }
  .cover.on { outline: none; }
</style>
