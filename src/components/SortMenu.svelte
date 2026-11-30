<script lang="ts" generics="S extends string, V extends string">
  import { Check } from "@lucide/svelte";
  import type { Component } from "svelte";
  import { onMount } from "svelte";

  /** Spotify's "Sort by / View as" menu (library "Recents", playlist "Custom order", album "List"). */
  let { anchor, sorts = [], sort, views = [], view, onsort, onview, onclose }: {
    anchor: HTMLElement;
    sorts?: { value: S; label: string }[];
    sort?: S;
    views?: { value: V; label: string; icon: Component<{ size?: number }> }[];
    view?: V;
    onsort?: (s: S) => void;
    onview?: (v: V) => void;
    onclose: () => void;
  } = $props();

  let el = $state<HTMLDivElement | null>(null);
  const r = $derived(anchor.getBoundingClientRect());

  onMount(() => {
    (el?.querySelector("[aria-checked=true]") as HTMLElement | null)?.focus();
    const down = (e: PointerEvent) => { if (el && !el.contains(e.target as Node) && !anchor.contains(e.target as Node)) onclose(); };
    window.addEventListener("pointerdown", down);
    return () => window.removeEventListener("pointerdown", down);
  });
</script>

<svelte:window onkeydown={(e) => { if (e.key === "Escape") { onclose(); anchor.focus(); } }} />

<div class="menu" role="menu" aria-label="Sort and view" bind:this={el} style:top="{r.bottom + 8}px" style:left="{Math.max(8, r.right - 208)}px">
  {#if sorts.length}
    <div class="head">Sort by</div>
    {#each sorts as s (s.value)}
      <button role="menuitemradio" aria-checked={sort === s.value} class:on={sort === s.value}
        onclick={() => { onsort?.(s.value); onclose(); }}>
        <span>{s.label}</span>{#if sort === s.value}<Check size={16} />{/if}
      </button>
    {/each}
  {/if}
  {#if views.length}
    {#if sorts.length}<div class="divider"></div>{/if}
    <div class="head">View as</div>
    {#each views as v (v.value)}
      {@const Icon = v.icon}
      <button role="menuitemradio" aria-checked={view === v.value} class:on={view === v.value}
        onclick={() => { onview?.(v.value); onclose(); }}>
        <span class="with-icon"><Icon size={16} />{v.label}</span>{#if view === v.value}<Check size={16} />{/if}
      </button>
    {/each}
  {/if}
</div>

<style>
  /* Measured: 208 px wide, 4 px padding and radius, #282828; heading 12/700; items 40 px, 14 px text. */
  .menu {
    position: fixed; z-index: 60; width: 208px; padding: 4px; border-radius: var(--radius-sm);
    background: #282828; box-shadow: var(--shadow-overlay);
  }
  .head { padding: 12px 8px 12px 12px; font-size: var(--fs-xs); line-height: var(--lh-xs); font-weight: var(--fw-bold); color: rgba(255, 255, 255, 0.7); }
  button {
    width: 100%; height: 40px; display: flex; align-items: center; justify-content: space-between;
    padding: 8px 8px 8px 12px; border-radius: var(--radius-xs); text-align: left;
    font-size: var(--fs-sm); line-height: var(--lh-sm); color: rgba(255, 255, 255, 0.9);
  }
  button:hover { background: var(--tinted); }
  .on { color: var(--accent-hover); }
  .with-icon { display: flex; align-items: center; gap: var(--sp-12); }
  .divider { height: 1px; margin: 4px 0; background: var(--divider); }
</style>
