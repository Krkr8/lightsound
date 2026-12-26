<script lang="ts">
  import { onMount, type Snippet } from "svelte";

  /** A dialog in the middle of the window; it is open as long as it is mounted. */
  let { title, onclose, children, actions }: { title: string; onclose: () => void; children: Snippet; actions: Snippet } = $props();

  let dialog = $state<HTMLDialogElement | null>(null);
  // showModal keeps the focus inside and closes with Escape; afterwards the focus goes back by itself.
  onMount(() => {
    dialog?.showModal();
    return () => dialog?.close();
  });
</script>

<dialog bind:this={dialog} aria-labelledby="dialog-title" oncancel={(e) => { e.preventDefault(); onclose(); }}
  onpointerdown={(e) => { if (e.target === dialog) onclose(); }}>
  <h2 id="dialog-title">{title}</h2>
  {@render children()}
  <div class="actions">{@render actions()}</div>
</dialog>

<style>
  dialog {
    width: min(420px, calc(100vw - 32px)); padding: 24px; border: 0; border-radius: 8px;
    background: #282828; color: var(--text); box-shadow: 0 16px 24px rgba(0, 0, 0, 0.3), 0 6px 8px rgba(0, 0, 0, 0.2);
  }
  dialog::backdrop { background: rgba(0, 0, 0, 0.7); }
  h2 { margin: 0 0 8px; font-size: 22px; line-height: 1.3; letter-spacing: -0.01em; overflow-wrap: anywhere; }
  dialog :global(p) { margin: 0 0 24px; color: var(--text-2); line-height: 1.5; overflow-wrap: anywhere; }
  .actions { display: flex; justify-content: flex-end; align-items: center; gap: 16px; }
  .actions :global(.cancel) { font-weight: 700; color: var(--text-2); padding: 8px 4px; }
  .actions :global(.cancel:hover:not(:disabled)) { color: var(--text); }
  .actions :global(.confirm) { height: 40px; padding: 0 24px; border-radius: 20px; font-weight: 700; background: var(--text); color: #000; }
  .actions :global(.confirm:hover:not(:disabled)) { transform: scale(1.04); }
  .actions :global(button:disabled) { opacity: 0.5; }
</style>
