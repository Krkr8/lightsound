<script lang="ts">
  import { Heart } from "@lucide/svelte";
  let { size = 48, radius = 4 }: { size?: number; radius?: number } = $props();
</script>

<div class="liked" style:width="{size}px" style:height="{size}px" style:border-radius="{radius}px" aria-hidden="true">
  <Heart size={Math.round(size * 0.4)} fill="currentColor" />
</div>

<style>
  .liked {
    flex: none; display: grid; place-items: center; color: #fff;
    background: linear-gradient(135deg, color-mix(in srgb, var(--accent) 55%, #000) 0%, var(--accent) 45%, color-mix(in srgb, var(--accent) 35%, #fff) 100%);
  }
</style>
