<script lang="ts">
  import type { Snippet } from "svelte";
  import { ChevronLeft, ChevronRight } from "@lucide/svelte";
  import CardGrid from "./CardGrid.svelte";

  let { title, children, onshowall, top, region, carousel = false, flush = false }: {
    title: string;
    children: Snippet;
    onshowall?: () => void;
    /** Between the heading and the cards (e.g. release-type chips). */
    top?: Snippet;
    /** data-region prefix for tools/measure. */
    region?: string;
    /** Home style: one scrolling row of 177.7 px cards with arrow buttons. */
    carousel?: boolean;
    /** Home spacing: 16 px between shelves instead of 40 px under each. */
    flush?: boolean;
  } = $props();

  let track = $state<HTMLDivElement | null>(null);
  let canBack = $state(false);
  let canForward = $state(false);
  function update() {
    if (!track) return;
    canBack = track.scrollLeft > 1;
    canForward = track.scrollLeft + track.clientWidth < track.scrollWidth - 1;
  }
  function page(dir: 1 | -1) {
    track?.scrollBy({ left: dir * (track.clientWidth - 48), behavior: "smooth" });
  }
  $effect(() => {
    if (!track) return;
    update();
    const ro = new ResizeObserver(update);
    ro.observe(track);
    return () => ro.disconnect();
  });
</script>

<section class:flush data-region={region}>
  <div class="head" data-region={region ? `${region}-header` : undefined}>
    <h2 data-region={region ? `${region}-title:text` : undefined}>{#if onshowall}<button class="title-link" onclick={onshowall}>{title}</button>{:else}{title}{/if}</h2>
    {#if onshowall}<button class="all" onclick={onshowall}><span data-region={region ? `${region}-showall:text` : undefined}>Show all</span></button>{/if}
  </div>
  {#if top}<div class="top">{@render top()}</div>{/if}
  {#if carousel}
    <div class="carousel">
      <div class="track" role="list" aria-label={title} bind:this={track} onscroll={update}>{@render children()}</div>
      {#if canBack}<button class="arrow prev" aria-label="Go back" onclick={() => page(-1)}><ChevronLeft size={16} /></button>{/if}
      {#if canForward}<button class="arrow next" aria-label="Go forward" onclick={() => page(1)}><ChevronRight size={16} /></button>{/if}
    </div>
  {:else}
    <CardGrid oneRow label={title}>{@render children()}</CardGrid>
  {/if}
</section>

<style>
  /* Measured: 48 px header (title 24/700 and "Show all" 14/700 on its bottom edge), 8 px to the
     cards, 40 px under the shelf. */
  section { padding-bottom: 40px; }
  section.flush { padding-bottom: 0; margin-bottom: var(--sp-16); }
  .head { display: flex; align-items: flex-end; justify-content: space-between; gap: 8px 12px; height: 48px; margin-bottom: var(--sp-8); border-radius: var(--radius-card); }
  h2 { margin: 0; font-size: var(--fs-xl); line-height: var(--lh-xl); font-weight: var(--fw-bold); min-width: 0; }
  .title-link { font: inherit; }
  .title-link:hover, .all:hover { text-decoration: underline; }
  .all { flex: none; margin-right: var(--sp-8); font-weight: var(--fw-bold); color: var(--text-2); }
  .all span { display: block; font-size: var(--fs-sm); line-height: var(--lh-sm); }
  .top { margin: var(--sp-8) 0 var(--sp-8); }
  /* Runs into the page's right padding so the next card peeks out, as in Spotify. */
  .carousel { position: relative; margin: 0 calc(-1 * var(--home-pad-x)) 0 -12px; }
  .track { display: flex; overflow-x: auto; scrollbar-width: none; scroll-snap-type: x mandatory; }
  .track::-webkit-scrollbar { display: none; }
  .track > :global(.card) { flex: 0 0 177.7px; scroll-snap-align: start; }
  .arrow {
    position: absolute; top: 50%; translate: 0 -50%; z-index: 2; width: 32px; height: 32px; border-radius: 50%;
    display: grid; place-items: center; background: var(--elevated); color: var(--text);
    box-shadow: var(--shadow-overlay); opacity: 0; transition: opacity var(--dur-fast);
  }
  section:hover .arrow, .arrow:focus-visible { opacity: 1; }
  .arrow:hover { background: var(--hover); }
  .prev { left: 8px; }
  .next { right: calc(var(--home-pad-x) - 32px); }
</style>
