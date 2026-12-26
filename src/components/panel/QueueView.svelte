<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { Shuffle } from "@lucide/svelte";
  import { player } from "../../lib/player.svelte";
  import { queue } from "../../lib/queue.svelte";
  import { home } from "../../lib/home.svelte";
  import { contextName } from "../../lib/nowFrom";
  import { overlayScroll } from "../../lib/scrollbar";
  import PanelHeader from "./PanelHeader.svelte";
  import QueueRow from "./QueueRow.svelte";
  import QueueList from "./QueueList.svelte";

  /** Spotify's Queue / Recently played tabs. */
  let tab = $state<"queue" | "history">("queue");
  onMount(() => { queue.show(player.shown.trackUri); home.load(); });
  const now = $derived(queue.data?.currently_playing ?? null);
  const upNext = $derived(queue.data?.queue ?? []);
  // The song from last time was only shown, so Spotify's queue was empty until it started.
  const playing = $derived(player.state.playing);
  $effect(() => {
    if (playing) untrack(() => { if (queue.data && !now) queue.changed(); });
  });
  const from = $derived(contextName(player.state));
</script>

<PanelHeader closeRegion="q-close">
  <div class="tabs" role="tablist" aria-label="Queue" data-region="q-tabs">
    <button role="tab" aria-selected={tab === "queue"} class:on={tab === "queue"} data-region="q-tab" onclick={() => (tab = "queue")}>Queue</button>
    <button role="tab" aria-selected={tab === "history"} class:on={tab === "history"} onclick={() => (tab = "history")}>Recently played</button>
  </div>
</PanelHeader>

<div class="body" use:overlayScroll>
  {#if tab === "queue"}
    {#if queue.error && !queue.data}
      <div class="empty"><h2>Couldn't load the queue</h2><p>{queue.error}</p><button class="retry" onclick={() => queue.refresh()}>Try again</button></div>
    {:else if !queue.data}
      <p class="hint">Loading the queue…</p>
    {:else}
      <section>
        <div class="head"><h2 data-region="q-heading:text">Now playing</h2></div>
        {#if now}<ul><QueueRow track={now} current region="q-row" /></ul>{:else}<p class="hint">Nothing is playing.</p>{/if}
        {#if now}
          <button class="shuffle" disabled={upNext.length < 2 || queue.shuffling} onclick={() => queue.shuffle()}>
            <Shuffle size={16} />{queue.shuffling ? "Shuffling…" : "Shuffle queue"}
          </button>
        {/if}
      </section>
      <section>
        <div class="head"><h2>{from ? `Next from: ${from}` : "Next up"}</h2></div>
        {#if upNext.length}
          <QueueList songs={upNext} />
        {:else}
          <p class="hint">Nothing queued. Right-click a song and choose "Add to queue".</p>
        {/if}
      </section>
    {/if}
  {:else}
    <section>
      {#if home.history.length}
        <ul>{#each home.history as h, i (h.played_at + i)}<QueueRow track={h.track} />{/each}</ul>
      {:else}
        <p class="hint">Songs you play show up here.</p>
      {/if}
    </section>
  {/if}
</div>

<style>
  /* Measured: tab list 4 px in (56 px, tabs 48 px, 14/700); sections 32 px headings, 24 px apart,
     rows 64 px in an 8 px inset. */
  .tabs { display: flex; margin: 4px 0 4px -12px; padding: 4px; height: 56px; }
  [role="tab"] {
    position: relative; height: 48px; padding: 6px 12px; display: flex; align-items: center; gap: 8px;
    font-size: var(--fs-sm); line-height: 14px; font-weight: var(--fw-bold); color: var(--text-2);
  }
  [role="tab"]:hover { color: var(--text); }
  [role="tab"].on { color: var(--text); }
  [role="tab"].on::after { content: ""; position: absolute; left: 12px; right: 12px; bottom: 10px; height: 2px; border-radius: 1px; background: var(--accent); }
  .body { flex: 1; min-height: 0; overflow-y: auto; padding: var(--sp-16) var(--sp-8) var(--sp-16); }
  section + section { margin-top: var(--sp-24); }
  .head { display: flex; align-items: center; height: 32px; padding: 0 var(--sp-8); margin-bottom: 2px; }
  h2 { margin: 0; font-size: var(--fs-md); line-height: var(--lh-md); font-weight: var(--fw-bold); }
  ul { margin: 0; padding: 0; }
  .shuffle {
    display: flex; align-items: center; justify-content: center; gap: var(--sp-8); height: 32px; margin: var(--sp-8) var(--sp-8) 0; padding: 0 var(--sp-16);
    border-radius: var(--radius-pill); background: var(--hover); font-size: var(--fs-sm); font-weight: var(--fw-medium); color: var(--text);
  }
  .shuffle:hover:not(:disabled) { background: var(--tinted); }
  .shuffle:disabled { opacity: 0.5; }
  .hint { padding: 0 var(--sp-8); color: var(--text-2); font-size: var(--fs-sm); line-height: 1.5; }
  .empty { padding: 0 var(--sp-8); color: var(--text-2); }
  .empty h2 { color: var(--text); }
  .retry { text-decoration: underline; color: var(--text); }
</style>
