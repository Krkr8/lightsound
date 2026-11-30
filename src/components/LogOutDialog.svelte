<script lang="ts">
  import { api } from "../lib/ipc";
  import { APP_NAME } from "../lib/app";
  import { ui } from "../lib/ui.svelte";
  import { notify } from "../lib/notify.svelte";

  let { ondone }: { ondone: () => void } = $props();

  let dialog = $state<HTMLDialogElement | null>(null);
  let busy = $state(false);

  // Follow the store flag; showModal gives focus trapping and Escape for free.
  $effect(() => {
    const open = ui.confirmLogOut;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });

  async function logOut() {
    busy = true;
    try {
      await api.logOut();
      ui.confirmLogOut = false;
      ondone();
    } catch (e) {
      notify.error(e);
    } finally {
      busy = false;
    }
  }
</script>

<dialog bind:this={dialog} aria-labelledby="logout-title" onclose={() => (ui.confirmLogOut = false)}
  onclick={(e) => { if (e.target === dialog && !busy) ui.confirmLogOut = false; }}>
  <h2 id="logout-title">Log out?</h2>
  <p>Log out of {APP_NAME} on this computer? You'll need to set it up again.</p>
  <div class="actions">
    <button class="cancel" disabled={busy} onclick={() => (ui.confirmLogOut = false)}>Cancel</button>
    <button class="confirm" disabled={busy} onclick={logOut}>{busy ? "Logging out…" : "Log out"}</button>
  </div>
</dialog>

<style>
  dialog {
    width: min(420px, calc(100vw - 32px)); padding: 24px; border: 0; border-radius: 8px;
    background: #282828; color: var(--text); box-shadow: 0 16px 24px rgba(0, 0, 0, 0.3), 0 6px 8px rgba(0, 0, 0, 0.2);
  }
  dialog::backdrop { background: rgba(0, 0, 0, 0.7); }
  h2 { margin: 0 0 8px; font-size: 22px; letter-spacing: -0.01em; }
  p { margin: 0 0 24px; color: var(--text-2); line-height: 1.5; }
  .actions { display: flex; justify-content: flex-end; align-items: center; gap: 16px; }
  .cancel { font-weight: 700; color: var(--text-2); padding: 8px 4px; }
  .cancel:hover:not(:disabled) { color: var(--text); transform: scale(1.04); }
  .confirm {
    height: 40px; padding: 0 24px; border-radius: 20px; font-weight: 700;
    background: var(--text); color: #000;
  }
  .confirm:hover:not(:disabled) { transform: scale(1.04); }
</style>
