<script lang="ts">
  import { X } from "@lucide/svelte";
  import { ui } from "../lib/ui.svelte";
  import { SHORTCUT_SECTIONS } from "../lib/shortcuts";

  let dialog = $state<HTMLDialogElement | null>(null);

  $effect(() => {
    const open = ui.showShortcuts;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });
</script>

<dialog bind:this={dialog} aria-labelledby="shortcuts-title" onclose={() => (ui.showShortcuts = false)}
  onclick={(e) => { if (e.target === dialog) ui.showShortcuts = false; }}>
  <header>
    <h2 id="shortcuts-title">Keyboard shortcuts</h2>
    <button class="close" aria-label="Close" onclick={() => (ui.showShortcuts = false)}><X size={24} /></button>
  </header>
  <p class="hint">Press <kbd>Ctrl</kbd> <kbd>/</kbd> to show or hide this list.</p>
  <div class="sections">
    {#each SHORTCUT_SECTIONS as section (section.title)}
      <section>
        <h3>{section.title}</h3>
        <dl>
          {#each section.items as item (item.action)}
            <div class="row">
              <dt>{item.label}</dt>
              <dd>
                {#each item.keys as combo, i (i)}
                  {#if i > 0}<span class="or">or</span>{/if}
                  {#each combo as k (k)}<kbd>{k}</kbd>{/each}
                {/each}
              </dd>
            </div>
          {/each}
        </dl>
      </section>
    {/each}
  </div>
</dialog>

<style>
  dialog {
    width: min(720px, calc(100vw - 32px)); max-height: min(720px, calc(100vh - 64px));
    padding: 0; border: 0; border-radius: var(--radius); overflow: hidden;
    background: var(--elevated); color: var(--text); box-shadow: 0 16px 24px rgba(0, 0, 0, 0.3), 0 6px 8px rgba(0, 0, 0, 0.2);
  }
  dialog[open] { display: flex; flex-direction: column; }
  dialog::backdrop { background: rgba(0, 0, 0, 0.7); }
  header { display: flex; align-items: center; justify-content: space-between; padding: var(--sp-24) var(--sp-24) 0; }
  h2 { margin: 0; font-size: var(--fs-xl); line-height: var(--lh-xl); font-weight: var(--fw-bold); }
  .close { display: grid; place-items: center; width: 32px; height: 32px; color: var(--text-2); border-radius: var(--radius-pill); }
  .close:hover { color: var(--text); transform: scale(var(--hover-scale)); }
  .hint { margin: var(--sp-8) var(--sp-24) var(--sp-16); color: var(--text-2); font-size: var(--fs-sm); }
  .sections { overflow-y: auto; padding: 0 var(--sp-24) var(--sp-24); }
  h3 { margin: var(--sp-16) 0 var(--sp-8); font-size: var(--fs-md); line-height: var(--lh-md); font-weight: var(--fw-bold); }
  dl { margin: 0; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-16); min-height: 40px; border-bottom: 1px solid var(--divider); }
  dt { font-size: var(--fs-sm); color: var(--text-2); }
  dd { margin: 0; display: flex; align-items: center; gap: var(--sp-4); flex: none; }
  kbd {
    display: inline-grid; place-items: center; min-width: 24px; height: 24px; padding: 0 var(--sp-8);
    border-radius: var(--radius-sm); background: var(--hover); color: var(--text);
    font: inherit; font-size: var(--fs-xs); font-weight: var(--fw-bold);
  }
  .or { margin: 0 var(--sp-4); font-size: var(--fs-xs); color: var(--text-2); }
</style>
