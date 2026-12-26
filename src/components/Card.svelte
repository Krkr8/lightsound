<script lang="ts">
  import { Play } from "@lucide/svelte";
  import { openItemMenu, type Item } from "../lib/itemMenu";
  import Cover from "./Cover.svelte";

  let {
    title,
    subtitle = "",
    image,
    round = false,
    onclick,
    onplay,
    oncontextmenu,
    item,
    region,
  }: {
    title: string;
    subtitle?: string;
    image?: string | null;
    round?: boolean;
    onclick: () => void;
    onplay?: () => void;
    oncontextmenu?: (e: MouseEvent) => void;
    /** The album, artist or playlist it stands for: right-click opens its menu. */
    item?: Item;
    /** data-region prefix for tools/measure (first card of a shelf). */
    region?: string;
  } = $props();
</script>

<div class="card" class:round oncontextmenu={oncontextmenu ?? ((e) => { if (item) openItemMenu(e, item); })} role="listitem">
  <button class="main" {onclick} title={title} data-region={region}>
    <span class="art" data-region={region ? `${region}-image` : undefined}><Cover src={image} size={180} radius={round ? 999 : 6} /></span>
    <span class="title ellipsis" data-region={region ? `${region}-title:text` : undefined}>{title}</span>
    {#if subtitle}<span class="sub" data-region={region ? `${region}-subtitle:text` : undefined}>{subtitle}</span>{/if}
  </button>
  {#if onplay}
    <div class="overlay">
      <button class="play" aria-label="Play {title}" onclick={onplay}><Play size={20} fill="currentColor" /></button>
    </div>
  {/if}
</div>

<style>
  /* Measured: 12 px padding, 6 px radius; image, 8 px, title 16/22, 4 px, subtitle 14/19 (2 lines). */
  .card { position: relative; min-width: 0; border-radius: var(--radius-card); transition: background var(--dur-fast); }
  .card:hover { background: var(--elevated); }
  .main { display: flex; flex-direction: column; width: 100%; padding: var(--card-pad); border-radius: var(--radius-card); text-align: left; min-width: 0; }
  .art { position: relative; display: block; border-radius: var(--radius-card); overflow: hidden; }
  .round .art { border-radius: 50%; }
  .art :global(img), .art :global(div) { width: 100% !important; height: auto !important; aspect-ratio: 1; }
  .title { margin-top: var(--sp-8); font-size: var(--fs-md); line-height: var(--lh-md); font-weight: var(--fw-semibold); color: var(--text); }
  .sub {
    margin-top: var(--sp-4); font-size: var(--fs-sm); line-height: var(--lh-sm); color: var(--text-2);
    display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  }
  /* Same box as the artwork, so the play button lands on its bottom-right corner. */
  .overlay { position: absolute; top: 12px; left: 12px; right: 12px; aspect-ratio: 1; pointer-events: none; }
  .play {
    position: absolute; right: 8px; bottom: 8px; width: var(--control-md); height: var(--control-md); border-radius: 50%;
    display: grid; place-items: center; background: var(--text); color: #000;
    box-shadow: 0 8px 8px rgba(0, 0, 0, 0.3); pointer-events: auto;
    opacity: 0; translate: 0 8px; transition: opacity 0.2s, translate 0.2s;
  }
  .card:hover .play, .play:focus-visible { opacity: 1; translate: 0 0; }
  .play:hover { transform: scale(var(--hover-scale)); }
</style>
