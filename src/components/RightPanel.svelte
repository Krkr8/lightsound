<script lang="ts">
  import { untrack } from "svelte";
  import { player } from "../lib/player.svelte";
  import { queue } from "../lib/queue.svelte";
  import { likes } from "../lib/likes.svelte";
  import { ui } from "../lib/ui.svelte";
  import NowPlayingView from "./panel/NowPlayingView.svelte";
  import QueueView from "./panel/QueueView.svelte";
  import DevicesView from "./panel/DevicesView.svelte";

  // Refresh the queue whenever the song on screen changes. Re-run only on the track URI.
  const trackUri = $derived(player.shown.trackUri);
  $effect(() => {
    const uri = trackUri;
    untrack(() => { if (uri) { queue.refresh(); likes.ensure([uri]); } });
  });
</script>

<aside class="right-panel" data-region="right" aria-label="Right panel">
  <div class="panel">
    {#if ui.rightTab === "queue"}<QueueView />
    {:else if ui.rightTab === "devices"}<DevicesView />
    {:else}<NowPlayingView />{/if}
  </div>
</aside>

<style>
  aside { grid-area: right; min-height: 0; }
  .panel { height: 100%; display: flex; flex-direction: column; background: var(--panel); border-radius: var(--radius); overflow: hidden; }
</style>
