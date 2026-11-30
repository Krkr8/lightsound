<script lang="ts">
  import { X } from "@lucide/svelte";
  import type { Snippet } from "svelte";
  import { ui } from "../../lib/ui.svelte";

  /** Right-panel header: 64 px, title (16/700) or tabs on the left, close (32 px) on the right. */
  let { title, children, titleRegion, closeRegion, hoverClose = false }: {
    title?: string; children?: Snippet; titleRegion?: string; closeRegion?: string;
    /** Now playing: the close button only shows while the panel is hovered. */
    hoverClose?: boolean;
  } = $props();
</script>

<header>
  {#if children}{@render children()}{:else}<h1 class="ellipsis" data-region={titleRegion}>{title}</h1>{/if}
  <button class="close" class:hover-only={hoverClose} aria-label="Close" title="Close" data-region={closeRegion} onclick={() => (ui.rightOpen = false)}><X size={16} /></button>
</header>

<style>
  header { flex: none; position: relative; display: flex; align-items: center; height: 64px; padding: 0 var(--sp-16); }
  h1 { margin: 0; flex: 1; min-width: 0; font-size: var(--fs-md); line-height: var(--lh-md); font-weight: var(--fw-bold); }
  .close {
    position: absolute; right: var(--sp-16); top: var(--sp-16); width: 32px; height: 32px; display: grid; place-items: center;
    color: var(--text-2);
  }
  .close:hover { color: var(--text); }
  .hover-only { opacity: 0; transition: opacity var(--dur-fast); }
  :global(.panel:hover) .hover-only, .hover-only:focus-visible { opacity: 1; }
</style>
