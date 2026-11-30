<script lang="ts">
  import { Speaker, LoaderCircle, CircleAlert } from "@lucide/svelte";
  import { player } from "../lib/player.svelte";
  import { engine, engineMessage } from "../lib/engine.svelte";

  /** Spotify's "Playing on …" strip under the player bar; we also use it for the player's own status. */
  let { needsReconnect = false }: { needsReconnect?: boolean } = $props();

  const device = $derived(player.state.device);
  const status = $derived(engine.status);
  const message = $derived(engineMessage(status, needsReconnect));
  let open = $state(false);
</script>

{#if device}
  <div class="strip remote" role="status">
    <Speaker size={16} />
    <span class="ellipsis">Playing on {device}</span>
  </div>
{:else if message}
  <div class="strip" class:error={status?.state !== "starting" || needsReconnect} role="status">
    {#if status?.state === "starting" && !needsReconnect}<LoaderCircle size={16} class="spin" />{:else}<CircleAlert size={16} />{/if}
    <span class="ellipsis" title={message}>{message}</span>
    {#if message.length > 80}
      <button class="more" aria-expanded={open} onclick={() => (open = !open)}>{open ? "Hide" : "Details"}</button>
    {/if}
    {#if open}<div class="details" role="dialog" aria-label="Player status">{message}</div>{/if}
  </div>
{/if}

<svelte:window onkeydown={(e) => { if (open && e.key === "Escape") open = false; }} />

<style>
  .strip {
    grid-area: strip;
    position: relative;
    display: flex; align-items: center; justify-content: flex-end; gap: var(--sp-8);
    height: 24px; margin: 0 calc(-1 * var(--gap));
    padding: 0 var(--sp-16);
    background: var(--elevated); color: var(--text);
    font-size: var(--fs-sm); line-height: var(--lh-sm); font-weight: var(--fw-bold);
  }
  .strip.remote { background: var(--accent); color: var(--accent-ink); }
  .strip.error { background: #5c1f26; }
  .strip :global(svg) { flex: none; }
  .strip :global(.spin) { animation: spin 1s linear infinite; }
  @keyframes spin { to { rotate: 360deg; } }
  .more { flex: none; text-decoration: underline; }
  .details {
    position: absolute; bottom: calc(100% + 8px); right: var(--sp-16); z-index: 40;
    width: min(400px, 80vw); padding: 12px 16px; border-radius: var(--radius-sm);
    background: var(--hover); color: var(--text); font-weight: var(--fw-regular); white-space: normal; user-select: text;
    box-shadow: var(--shadow-overlay);
  }
</style>
