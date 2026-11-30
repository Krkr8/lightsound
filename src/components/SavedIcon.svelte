<script lang="ts">
  import { CirclePlus } from "@lucide/svelte";
  /** Spotify's add / saved glyph: an outlined plus, or a filled accent circle with a check. */
  let { saved, size = 16 }: { saved: boolean; size?: number } = $props();
</script>

{#if saved}
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
    <circle cx="8" cy="8" r="8" fill="var(--accent)" />
    <path d="M4.6 8.2 7 10.5l4.4-4.8" fill="none" stroke="var(--accent-ink)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
{:else}
  <CirclePlus {size} strokeWidth={1.75} />
{/if}
