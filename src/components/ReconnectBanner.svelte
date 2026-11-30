<script lang="ts">
  import { CircleAlert } from "@lucide/svelte";
  import { api } from "../lib/ipc";
  import { notify } from "../lib/notify.svelte";

  let { ondone }: { ondone: () => void } = $props();

  let waiting = $state(false);
  let cancelled = false;

  async function reconnect() {
    waiting = true;
    cancelled = false;
    try {
      await api.connectLibrary();
    } catch (e) {
      if (!cancelled) notify.error(e);
    } finally {
      waiting = false;
      ondone();
    }
  }

  function cancel() {
    cancelled = true;
    api.cancelLogin().catch(() => {});
  }
</script>

<div class="banner" role="region" aria-label="Playback setup">
  <CircleAlert size={18} />
  <p>Reconnect your library once to turn on playback.</p>
  {#if waiting}
    <span class="waiting">Waiting for the browser…</span>
    <button class="link" onclick={cancel}>Cancel</button>
  {:else}
    <button class="btn" onclick={reconnect}>Reconnect</button>
  {/if}
</div>

<style>
  .banner {
    display: flex; align-items: center; gap: 12px; min-height: 48px; padding: 8px 12px 8px 16px;
    background: color-mix(in srgb, var(--accent) 22%, var(--panel)); color: var(--text);
  }
  .banner :global(svg) { flex: none; color: var(--accent-hover); }
  p { flex: 1; min-width: 0; margin: 0; font-size: 14px; font-weight: 600; }
  .btn {
    flex: none; height: 32px; padding: 0 16px; border-radius: 16px; font-size: 14px; font-weight: 700;
    background: var(--text); color: #000;
  }
  .btn:hover { transform: scale(1.04); }
  .waiting { flex: none; font-size: 14px; color: var(--text-2); }
  .link { flex: none; font-size: 14px; color: var(--text-2); text-decoration: underline; padding: 0 4px; }
  .link:hover { color: var(--text); }
</style>
