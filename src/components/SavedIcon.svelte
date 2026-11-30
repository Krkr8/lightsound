<script lang="ts">
  import { Heart } from "@lucide/svelte";
  /** The add / saved glyph: an outlined heart, or a filled red one once the song is in Liked Songs. */
  let { saved, size = 16 }: { saved: boolean; size?: number } = $props();
</script>

{#if saved}
  <Heart {size} strokeWidth={1.75} fill="var(--liked)" color="var(--liked)" />
{:else}
  <Heart {size} strokeWidth={1.75} />
{/if}
