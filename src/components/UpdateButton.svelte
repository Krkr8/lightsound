<script lang="ts">
  import { ArrowDownToLine, LoaderCircle } from "@lucide/svelte";
  import { openExternal } from "../lib/transport";
  import { isBusy, updateLabel, updater } from "../lib/updater.svelte";

  /** Shown in the top bar only when there is a newer version (or one is being installed). */
  const visible = $derived(
    !!updater.info?.available && ["available", "downloading", "installing", "restarting", "error"].includes(updater.phase),
  );
  const busy = $derived(isBusy(updater.phase));
  const label = $derived(updater.phase === "error" ? "Retry update" : updateLabel(updater.phase, updater.info, updater.progress));
  const tip = $derived(
    updater.phase === "error" && updater.error
      ? updater.error
      : updater.info?.canInstall
        ? `LightSound ${updater.info.latest} is ready to install. The app restarts when it's done.`
        : "Open the download page",
  );

  function onclick() {
    if (!updater.info) return;
    if (updater.info.canInstall) updater.install();
    else openExternal(updater.info.pageUrl).catch(() => {});
  }
</script>

{#if visible}
  <button class="update" class:error={updater.phase === "error"} disabled={busy} data-tip={tip} {onclick} aria-live="polite">
    {#if busy}<LoaderCircle size={16} class="spin" aria-hidden="true" />{:else}<ArrowDownToLine size={16} aria-hidden="true" />{/if}
    <span>{label}</span>
  </button>
{/if}

<style>
  .update {
    display: inline-flex; align-items: center; gap: 6px; flex: none;
    height: 32px; padding: 0 14px; border-radius: var(--radius-pill);
    background: var(--accent); color: var(--accent-ink); font-size: var(--fs-sm); font-weight: var(--fw-bold);
    white-space: nowrap; transition: background-color var(--dur-fast);
  }
  .update:hover:not(:disabled) { background: var(--accent-hover); }
  .update:disabled { opacity: 1; cursor: progress; }
  .update.error { background: var(--danger); }
  .update :global(.spin) { animation: spin 1s linear infinite; }
  @keyframes spin { to { rotate: 360deg; } }
</style>
