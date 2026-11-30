<script lang="ts">
  import { Music } from "@lucide/svelte";
  let { src, size = 48, radius = 4, alt = "", region }: { src?: string | null; size?: number; radius?: number; alt?: string; region?: string } = $props();
</script>

{#if src}
  <img {src} {alt} width={size} height={size} style:border-radius="{radius}px" loading="lazy" data-region={region} />
{:else}
  <div class="ph" style:width="{size}px" style:height="{size}px" style:border-radius="{radius}px">
    <Music size={Math.round(size * 0.4)} />
  </div>
{/if}

<style>
  img { object-fit: cover; flex: none; background: var(--elevated); }
  .ph { display: grid; place-items: center; background: var(--elevated); color: var(--text-3); flex: none; }
</style>
