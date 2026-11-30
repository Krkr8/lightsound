<script lang="ts">
  import type { Snippet } from "svelte";

  let { children, oneRow = false, label }: { children: Snippet; oneRow?: boolean; label?: string } = $props();
</script>

<!-- oneRow: extra cards wrap into zero-height rows and are clipped, like Spotify's shelves. -->
<div class="grid" class:one-row={oneRow} role="list" aria-label={label}>
  {@render children()}
</div>

<style>
  /* Spotify's shelf grid: auto-fill 180 px minimum columns, no gap, cards' 12 px padding bleeding out. */
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); grid-auto-rows: min-content; margin: 0 -12px; }
  .one-row { grid-template-rows: auto; grid-auto-rows: 0; overflow: hidden; }
</style>
