<script lang="ts">
  import { Search, List, AlignJustify } from "@lucide/svelte";
  import { TRACK_SORT_LABELS, type TrackSort } from "../lib/trackSort";
  import { ui } from "../lib/ui.svelte";
  import SortMenu from "./SortMenu.svelte";

  /** Right side of a playlist/album action bar: "Search in playlist" and the sort/view button. */
  let {
    sort = $bindable<TrackSort>("custom"),
    query = $bindable(""),
    sortable = true,
    searchLabel = "Search in playlist",
  }: { sort?: TrackSort; query?: string; sortable?: boolean; searchLabel?: string } = $props();

  let searching = $state(false);
  let input = $state<HTMLInputElement | null>(null);
  let btn = $state<HTMLButtonElement | null>(null);
  let open = $state(false);
  const label = $derived(sortable ? TRACK_SORT_LABELS[sort] : ui.trackView === "compact" ? "Compact" : "List");
  const Icon = $derived(ui.trackView === "compact" ? AlignJustify : List);
</script>

{#if sortable}
  {#if searching || query}
    <label class="search">
      <Search size={16} />
      <input bind:this={input} bind:value={query} placeholder={searchLabel} aria-label={searchLabel}
        onblur={() => { if (!query) searching = false; }}
        onkeydown={(e) => { if (e.key === "Escape") { query = ""; searching = false; } }} />
    </label>
  {:else}
    <button class="icon" aria-label={searchLabel} onclick={() => { searching = true; queueMicrotask(() => input?.focus()); }}>
      <Search size={16} />
    </button>
  {/if}
{/if}
<button class="sort" bind:this={btn} aria-expanded={open} aria-haspopup="menu" data-region="action-sort" onclick={() => (open = !open)}>
  <span>{label}</span><Icon size={16} />
</button>

{#if open && btn}
  <SortMenu
    anchor={btn}
    sorts={sortable ? (Object.keys(TRACK_SORT_LABELS) as TrackSort[]).map((value) => ({ value, label: TRACK_SORT_LABELS[value] })) : []}
    {sort}
    onsort={(s) => (sort = s)}
    views={[{ value: "compact" as const, label: "Compact", icon: AlignJustify }, { value: "list" as const, label: "List", icon: List }]}
    view={ui.trackView}
    onview={(v) => (ui.trackView = v)}
    onclose={() => (open = false)}
  />
{/if}

<style>
  .icon { width: 32px; height: 32px; display: grid; place-items: center; border-radius: 50%; color: var(--text-2); }
  .icon:hover { color: var(--text); background: var(--tinted); }
  .search {
    display: flex; align-items: center; gap: var(--sp-8); height: 32px; padding: 0 var(--sp-8); width: 200px;
    border-radius: var(--radius-sm); background: var(--tinted); color: var(--text-2);
  }
  .search input { flex: 1; min-width: 0; border: 0; outline: none; background: none; color: var(--text); font-size: var(--fs-sm); }
  .sort {
    display: flex; align-items: center; gap: var(--sp-8); height: 32px; padding: 0 var(--sp-8); border-radius: var(--radius-sm);
    color: var(--text-2); font-size: 13.33px;
  }
  .sort span { font-size: var(--fs-sm); line-height: var(--lh-sm); }
  .sort:hover { color: var(--text); }
</style>
