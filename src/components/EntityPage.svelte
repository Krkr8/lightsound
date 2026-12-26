<script lang="ts">
  import type { Snippet } from "svelte";
  import { Play, Pause, Shuffle } from "@lucide/svelte";
  import { ui } from "../lib/ui.svelte";
  import { entityHeader, headerTitleSize } from "../lib/layout";
  import { overlayScroll } from "../lib/scrollbar";
  import { keepScroll } from "../lib/keepScroll";
  import { router } from "../lib/router.svelte";
  import { coverColor, headerColors } from "../lib/coverColor";
  import Cover from "./Cover.svelte";

  /**
   * Album / playlist / Liked Songs page frame, laid out like Spotify 1.2.95: a fluid header (cover,
   * type, fitted title, meta line) under a sticky 64 px bar that shows play + title once scrolled,
   * then the action bar (play, shuffle, extra buttons; tools on the right) and the body.
   */
  let {
    kind,
    title,
    image,
    art,
    meta,
    color,
    flat = false,
    playing = false,
    canPlay = true,
    shuffle = false,
    onplay,
    onshuffle,
    actions,
    tools,
    children,
    onnearend,
    scroller = $bindable(null),
    titleKind = "entity",
    round = false,
    metaRegion = "entity-meta",
    ontitle,
  }: {
    kind: string;
    title: string;
    image?: string | null;
    /** Replaces the cover image (the Liked Songs tile). */
    art?: Snippet<[number]>;
    meta?: Snippet;
    /** Fixed header colour (Liked Songs). Without it the colours come from `image`. */
    color?: string;
    /** One flat colour under a black fade (Liked Songs, artists) instead of colour-over-dark. */
    flat?: boolean;
    playing?: boolean;
    canPlay?: boolean;
    shuffle?: boolean;
    onplay: () => void;
    onshuffle?: () => void;
    /** Extra action-bar buttons after shuffle (save, more). */
    actions?: Snippet;
    /** Right side of the action bar (search, sort/view). */
    tools?: Snippet;
    children?: Snippet;
    /** Called when the user scrolls near the end (load the next page). */
    onnearend?: () => void;
    scroller?: HTMLDivElement | null;
    titleKind?: "entity" | "artist";
    round?: boolean;
    metaRegion?: string;
    /** Clicking the title does this (own playlists: edit the details). */
    ontitle?: () => void;
  } = $props();

  const entry = router.entry;

  // Header colours from the cover: bright at the top fading into a dark shade of the same hue.
  let colors = $state(headerColors(null));
  $effect(() => {
    const url = image;
    if (!url) { colors = headerColors(null); return; }
    coverColor(url).then((rgb) => { if (image === url) colors = headerColors(rgb); });
  });
  const hc = $derived(color ?? colors.bright);
  const hcDark = $derived(color ?? colors.dark);

  const main = $derived(ui.widths.main);
  const h = $derived(entityHeader(main, ui.windowHeight));
  const narrow = $derived(main < 600);
  const playSize = $derived(narrow ? 48 : 56);

  let canvas: HTMLCanvasElement | undefined;
  /** Width of the title set at 96 px in our title font. */
  function widthAt96(text: string): number {
    canvas ??= document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return text.length * 55;
    ctx.font = `700 96px "Poppins", sans-serif`;
    return ctx.measureText(text).width;
  }
  let fontsReady = $state(false);
  $effect(() => { document.fonts?.ready.then(() => (fontsReady = true)); });
  const available = $derived(main - 3 * h.spacing - h.image);
  // Re-measured once web fonts have loaded (fontsReady), since the width depends on the font.
  const titleSize = $derived(fontsReady || !fontsReady ? headerTitleSize(widthAt96(title), available, main, titleKind) : 32);

  let scrollTop = $state(0);
  /** The sticky bar fades in once the header has scrolled away, like Spotify's. */
  const barOpacity = $derived(Math.min(1, Math.max(0, (scrollTop - (h.height - 128)) / 64)));
  const barContent = $derived(scrollTop > h.height + 40);

  function onscroll() {
    if (!scroller) return;
    scrollTop = scroller.scrollTop;
    if (onnearend && scroller.scrollTop + scroller.clientHeight > scroller.scrollHeight - 600) onnearend();
  }
</script>

<div class="page" class:narrow class:flat={flat || !!color} bind:this={scroller} use:overlayScroll use:keepScroll={entry} {onscroll}
  style:--hc={hc} style:--hc-dark={hcDark} style:--spacing="{h.spacing}px"
  data-stuck={scrollTop > h.height + 96 - 64}>
  <div class="topbar" data-region="entity-topbar">
    <div class="topbar-bg" style:opacity={barOpacity}></div>
    <div class="topbar-content" class:show={barContent}>
      <button class="play small" aria-label={playing ? "Pause" : `Play ${title}`} disabled={!canPlay} onclick={onplay}>
        {#if playing}<Pause size={20} fill="currentColor" />{:else}<Play size={20} fill="currentColor" />{/if}
      </button>
      <span class="bar-title ellipsis">{title}</span>
    </div>
  </div>

  <div class="hero" style:height="{h.height}px">
    <div class="content" data-region={titleKind === "artist" ? "artist-header" : "entity-header"} style:height="{h.height - h.spacing}px">
      <div class="image" class:round style:width="{h.image}px" style:height="{h.image}px" data-region="entity-image">
        {#if art}{@render art(h.image)}{:else}<Cover src={image} size={h.image} radius={round ? h.image / 2 : 4} />{/if}
      </div>
      <div class="info">
        {#if kind}<span class="type" data-region="entity-type:text">{kind}</span>{/if}
        <h1 data-region={titleKind === "artist" ? "artist-title" : "entity-title"} style:font-size="{titleSize}px">
          {#if ontitle}<button class="rename" title="Edit details" onclick={ontitle}>{title}</button>{:else}{title}{/if}
        </h1>
        {#if meta}<div class="meta" data-region={metaRegion || undefined}>{@render meta()}</div>{/if}
      </div>
    </div>
  </div>

  <div class="body">
    <div class="action-bar">
      <div class="action-row" class:narrow data-region="action-bar">
        <button class="play" style:width="{playSize}px" style:height="{playSize}px" data-region="action-play"
          aria-label={playing ? "Pause" : `Play ${title}`} disabled={!canPlay} onclick={onplay}>
          {#if playing}<Pause size={24} fill="currentColor" />{:else}<Play size={24} fill="currentColor" />{/if}
        </button>
        {#if onshuffle}
          <button class="action" class:on={shuffle} data-region="action-shuffle"
            aria-label={shuffle ? `Disable Shuffle for ${title}` : `Enable Shuffle for ${title}`} onclick={onshuffle}>
            <Shuffle size={narrow ? 24 : 32} strokeWidth={1.5} />
          </button>
        {/if}
        {#if actions}{@render actions()}{/if}
        {#if tools}<div class="tools">{@render tools()}</div>{/if}
      </div>
    </div>
    {#if children}{@render children()}{/if}
  </div>
</div>

<style>
  .page {
    position: relative; height: 100%; overflow-y: auto;
    container: main / inline-size;
    background: var(--panel);
  }
  /* Sticky 64 px bar over the header (Spotify's entity top bar). */
  .topbar { position: sticky; top: 0; z-index: 3; height: var(--entity-topbar-h); margin-bottom: calc(-1 * var(--entity-topbar-h)); }
  .topbar-bg {
    position: absolute; inset: 0; pointer-events: none;
    background: var(--hc-dark);
  }
  .flat .topbar-bg { background: linear-gradient(rgba(0, 0, 0, 0.5), rgba(0, 0, 0, 0.5)), var(--hc); }
  .topbar-content {
    position: relative; height: 100%; display: flex; align-items: center; gap: var(--sp-8);
    padding: var(--sp-8) var(--sp-16); opacity: 0; pointer-events: none; transition: opacity var(--dur-med);
  }
  .topbar-content.show { opacity: 1; pointer-events: auto; }
  .bar-title { font-size: var(--fs-xl); line-height: var(--lh-xl); font-weight: var(--fw-bold); }
  /* Fluid header: cover 128–232 px, height min(30vh, …), spacing 16–24 px (see lib/layout.ts). */
  /* Reference: dark shade as the base, the cover colour fading out over it (interpolated in OKLCH). */
  .hero {
    padding-bottom: var(--spacing); color: var(--text);
    background-color: var(--hc-dark);
    background-image: linear-gradient(var(--hc), transparent);
    background-image: linear-gradient(in oklch, var(--hc), transparent);
    transition: background-color var(--dur-slow);
  }
  .flat .hero { background: linear-gradient(transparent 0, rgba(0, 0, 0, 0.5) 100%), var(--hc); }
  .content { display: flex; align-items: flex-end; padding: 0 var(--spacing); }
  .image { flex: none; margin-inline-end: var(--spacing); }
  .image > :global(*) { box-shadow: 0 4px 60px rgba(0, 0, 0, 0.5); }
  .image :global(img), .image :global(.liked) { width: 100% !important; height: 100% !important; }
  .info { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: flex-end; }
  .type { font-size: var(--fs-sm); line-height: var(--lh-sm); }
  h1 {
    margin: 0 4px 0 0; font-weight: var(--fw-black); line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .rename { max-width: 100%; font: inherit; color: inherit; overflow: hidden; text-overflow: ellipsis; vertical-align: top; }
  .meta {
    display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); margin-top: var(--sp-8);
    min-height: 24px; font-size: var(--fs-md); color: rgba(255, 255, 255, 0.7);
  }
  .meta > :global(*) { font-size: var(--fs-sm); line-height: var(--lh-sm); }
  .narrow .meta { min-height: 20px; line-height: 20px; }
  .narrow .meta > :global(img) { display: none; }
  .meta :global(strong) { color: var(--text); font-weight: var(--fw-bold); }
  /* The header colour fades into the panel behind the action bar and the first rows. */
  .body {
    background-color: var(--panel);
    background-image: linear-gradient(color-mix(in srgb, var(--hc-dark) 70%, transparent), transparent);
    background-image: linear-gradient(in oklch, color-mix(in srgb, var(--hc-dark) 70%, transparent), transparent);
    background-size: 100% 232px; background-repeat: no-repeat;
  }
  .flat .body {
    background-image: linear-gradient(rgba(0, 0, 0, 0.6), var(--panel)), linear-gradient(var(--hc), var(--hc));
  }
  .action-bar { padding: var(--spacing); }
  .action-row { display: flex; align-items: center; gap: var(--spacing); height: 56px; }
  .action-row.narrow { height: 48px; }
  .play {
    flex: none; border-radius: var(--radius-pill); display: grid; place-items: center;
    background: var(--text); color: #000;
    transition: transform var(--dur-fast) var(--ease);
  }
  .play:hover:not(:disabled) { transform: scale(var(--hover-scale)); }
  .play:disabled { opacity: 0.4; }
  .play.small { width: 48px; height: 48px; }
  .action { flex: none; display: flex; align-items: center; justify-content: center; gap: var(--sp-8); color: var(--text-2); border-radius: var(--radius-pill); }
  .action:hover { color: var(--text); transform: scale(var(--hover-scale)); }
  .action.on { color: var(--accent); }
  .tools { margin-left: auto; display: flex; align-items: center; gap: var(--sp-8); }
</style>
