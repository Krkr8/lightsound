<script lang="ts">
  import { tick } from "svelte";
  import { menu } from "../lib/menu.svelte";

  let el = $state<HTMLDivElement | null>(null);
  let pos = $state({ left: 0, top: 0 });

  // Place the menu at the pointer, flipped/clamped so it never leaves the window.
  $effect(() => {
    const m = menu.current;
    void menu.items; // a label that changes while open can change the size
    if (!m) return;
    pos = { left: m.x, top: m.y };
    tick().then(() => {
      if (!el) return;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const left = Math.max(8, Math.min(m.x, innerWidth - w - 8));
      const top = m.y + h > innerHeight - 8 ? Math.max(8, m.y - h) : m.y;
      pos = { left, top };
      if (!el.contains(document.activeElement)) el.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    });
  });

  function onkeydown(e: KeyboardEvent) {
    if (!menu.current || !el) return;
    if (e.key === "Escape") {
      e.preventDefault();
      const opener = menu.current.opener;
      menu.close();
      opener?.focus();
      return;
    }
    if (e.key === "Tab") {
      menu.close();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const buttons = [...el.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === "ArrowDown" ? (i + 1) % buttons.length : (i - 1 + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }

  function onpointerdown(e: PointerEvent) {
    if (menu.current && el && !el.contains(e.target as Node)) menu.close();
  }
</script>

<svelte:window {onkeydown} {onpointerdown} onblur={() => menu.close()} onresize={() => menu.close()} />
<svelte:document onscrollcapture={() => menu.close()} />

{#if menu.current}
  <div class="menu" role="menu" tabindex="-1" bind:this={el} style:left="{pos.left}px" style:top="{pos.top}px" oncontextmenu={(e) => e.preventDefault()}>
    {#each menu.items as item, i (i)}
      {#if item.divider && i > 0}<div class="divider" role="separator"></div>{/if}
      <button role="menuitem" disabled={item.disabled} onclick={() => { menu.close(); item.action(); }}>{item.label}</button>
    {/each}
  </div>
{/if}

<style>
  .menu {
    position: fixed; z-index: 50; min-width: 208px; max-width: 350px; padding: 4px;
    background: #282828; border-radius: 4px; box-shadow: 0 16px 24px rgba(0, 0, 0, 0.3), 0 6px 8px rgba(0, 0, 0, 0.2);
  }
  button {
    display: block; width: 100%; height: 40px; padding: 8px 8px 8px 12px; border-radius: 2px; text-align: left; font-size: 14px; line-height: 24px;
    color: rgba(255, 255, 255, 0.9); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  button:hover:not(:disabled), button:focus-visible { background: rgba(255, 255, 255, 0.1); outline: none; }
  .divider { height: 1px; margin: 4px 0; background: rgba(255, 255, 255, 0.1); }
</style>
