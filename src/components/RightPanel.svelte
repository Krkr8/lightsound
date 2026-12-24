<script lang="ts">
  import { untrack } from "svelte";
  import { player } from "../lib/player.svelte";
  import { queue } from "../lib/queue.svelte";
  import { likes } from "../lib/likes.svelte";
  import { ui } from "../lib/ui.svelte";
  import NowPlayingView from "./panel/NowPlayingView.svelte";
  import QueueView from "./panel/QueueView.svelte";
  import DevicesView from "./panel/DevicesView.svelte";

  // The queue follows the song on screen. Re-run only on the track URI.
  const trackUri = $derived(player.shown.trackUri);
  $effect(() => {
    const uri = trackUri;
    untrack(() => { if (uri) { queue.show(uri); likes.ensure([uri]); } });
  });
  // Both change what comes next.
  const order = $derived(`${player.state.shuffle} ${player.state.repeat}`);
  let last = untrack(() => order);
  $effect(() => {
    if (order === last) return;
    last = order;
    untrack(() => { if (queue.data) queue.changed(); });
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
