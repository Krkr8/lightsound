<script lang="ts">
  import { Ellipsis, Play } from "@lucide/svelte";
  import { likes } from "../lib/likes.svelte";
  import { addOrSave, openSongMenu, openSongMenuAt } from "../lib/actions";
  import type { Track } from "../lib/ipc";
  import Cover from "./Cover.svelte";
  import SavedIcon from "./SavedIcon.svelte";
  import type { Snippet } from "svelte";

  /**
   * A row of Spotify's search list: 64 px (top result: 104 px with a 72 px image), image, title,
   * "Type • Artist" line, a type pill, and for songs an add button and the song menu.
   */
  let { image, round = false, title, subtitle, pill, track, big = false, onclick, onplay, region }: {
    image?: string | null;
    round?: boolean;
    title: string;
    subtitle?: Snippet;
    pill?: string;
    /** The song, if this is one: right-click opens its menu, and list rows get the add and "…" buttons. */
    track?: Track;
    big?: boolean;
    onclick: () => void;
    onplay?: () => void;
    region?: string;
  } = $props();

  const size = $derived(big ? 72 : 48);
  const saved = $derived(track ? likes.has(track.uri) : false);
  const r = (s: string) => (region ? `${region}${s}` : undefined);
</script>

<div class="row" class:big role="row" tabindex="-1" data-region={region} oncontextmenu={(e) => openSongMenu(e, track ?? null)}>
  <button class="main" {onclick} ondblclick={onplay}>
    <span class="media" class:round data-region={r("-media")}>
      <Cover src={image} {size} radius={round ? size / 2 : 4} />
      {#if onplay && !big}<span class="play" role="presentation"><Play size={16} fill="currentColor" /></span>{/if}
    </span>
    <span class="text">
      <span class="title ellipsis" data-region={r("-title:text")}><span>{title}</span></span>
      {#if subtitle}<span class="sub ellipsis" data-region={r("-subtitle:text")}><span>{@render subtitle()}</span></span>{/if}
    </span>
  </button>
  {#if pill || (track && !big)}
    <!-- Spotify's 250 px slot: type pill on the left, add and "…" buttons on the right. -->
    <span class="slot">
      {#if pill}<span class="pill">{pill}</span>{/if}
      {#if track && !big}
        <button class="add" class:on={saved} aria-label={saved ? "Add to playlist" : "Add to Liked Songs"} data-region={r("-add")}
          onclick={(e) => addOrSave(track.uri, e.currentTarget)}>
          <SavedIcon {saved} />
        </button>
        <button class="more" aria-label="More options for {title}" onclick={(e) => openSongMenuAt(e.currentTarget, track)}>
          <Ellipsis size={16} />
        </button>
      {/if}
    </span>
  {/if}
  {#if onplay && big}
    <button class="big-play" aria-label="Play {title}" onclick={onplay}><Play size={20} fill="currentColor" /></button>
  {/if}
</div>

<style>
  .row {
    position: relative; display: flex; align-items: center; gap: 8px 12px; height: 64px; padding: 8px 12px;
    border-radius: var(--radius-card);
  }
  .row:hover { background: var(--tinted); }
  .row.big { height: 104px; padding: 16px; background: var(--hover); }
  .row.big:hover { background: #333; }
  .main { flex: 1; min-width: 0; display: flex; align-items: center; gap: var(--sp-12); text-align: left; height: 100%; }
  .big .main { gap: var(--sp-24); }
  .media { position: relative; flex: none; display: block; }
  .play { position: absolute; inset: 0; display: none; place-items: center; background: rgba(0, 0, 0, 0.5); border-radius: 4px; color: var(--text); }
  .row:hover .play { display: grid; }
  .text { display: flex; flex-direction: column; min-width: 0; }
  .title, .sub { display: flex; min-width: 0; font-size: var(--fs-md); }
  .title > span, .sub > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .title > span { font-size: var(--fs-md); line-height: var(--lh-md); font-weight: var(--fw-medium); color: var(--text); }
  .big .title { line-height: 29px; }
  .big .title > span { font-size: var(--fs-xl); line-height: 29px; font-weight: var(--fw-bold); }
  .sub { margin-top: 2px; }
  .sub > span { font-size: var(--fs-sm); line-height: var(--lh-sm); color: var(--text-2); }
  .slot { flex: none; width: min(250px, 40%); display: flex; align-items: center; }
  .slot .add { margin-left: auto; }
  .pill {
    flex: none; padding: 2px 8px; border-radius: var(--radius-sm); background: var(--hover);
    font-size: var(--fs-xs); line-height: var(--lh-xs); font-weight: var(--fw-bold); color: var(--text-2);
  }
  .add { flex: none; width: 16px; height: 32px; padding: 8px 0; display: grid; place-items: center; gap: 8px; border-radius: var(--radius-pill); color: var(--text-2); }
  .more { flex: none; width: 16px; height: 32px; margin-left: var(--sp-12); display: grid; place-items: center; color: var(--text-2); opacity: 0; }
  .row:hover .more, .row:focus-within .more { opacity: 1; }
  .add:hover, .more:hover { color: var(--text); transform: scale(var(--hover-scale)); }
  .big-play {
    position: absolute; right: 16px; top: 50%; translate: 0 -50%; width: 48px; height: 48px; border-radius: 50%;
    display: grid; place-items: center; background: var(--text); color: #000; opacity: 0; transition: opacity var(--dur-fast);
  }
  .row:hover .big-play, .big-play:focus-visible { opacity: 1; }
  @container main (max-width: 600px) { .pill { display: none; } }
</style>
