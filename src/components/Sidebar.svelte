<script lang="ts">
  import { Library, Plus, Search, Maximize2, Minimize2, List, LayoutGrid, AlignJustify } from "@lucide/svelte";
  import { ui } from "../lib/ui.svelte";
  import { library } from "../lib/library.svelte";
  import { SORT_LABELS, type LibrarySort } from "../lib/librarySort";
  import LibraryList from "./LibraryList.svelte";
  import LibraryChips from "./LibraryChips.svelte";
  import SortMenu from "./SortMenu.svelte";
  import { overlayScroll } from "../lib/scrollbar";
  import { router } from "../lib/router.svelte";
  import { untrack } from "svelte";

  /** The icon rail (narrow windows, or collapsed by the user): see ui.widths. */
  let { collapsed, oncreate }: { collapsed: boolean; oncreate?: () => void } = $props();

  const expanded = $derived(ui.libExpanded && !collapsed);
  let searching = $state(false);
  let searchInput = $state<HTMLInputElement | null>(null);
  let sortBtn = $state<HTMLButtonElement | null>(null);
  let sortOpen = $state(false);

  function openSearch() {
    searching = true;
    queueMicrotask(() => searchInput?.focus());
  }
  // Leaving the expanded library: opening anything (an item, Home, Search, Back) shows that page.
  $effect(() => {
    void router.current;
    untrack(() => { ui.libExpanded = false; });
  });
  function onkeydown(e: KeyboardEvent) {
    if (e.key === "Escape" && expanded && !sortOpen && !e.defaultPrevented) ui.libExpanded = false;
  }
  const ViewIcon = $derived(expanded || library.prefs.view === "grid" ? LayoutGrid : library.prefs.view === "compact" ? AlignJustify : List);
</script>

<svelte:window {onkeydown} />

{#snippet tools()}
  {#if searching || library.query}
    <label class="lib-search">
      <Search size={16} />
      <input bind:this={searchInput} bind:value={library.query} placeholder="Search in Your Library" aria-label="Search in Your Library"
        onblur={() => { if (!library.query) searching = false; }}
        onkeydown={(e) => { if (e.key === "Escape") { library.query = ""; searching = false; } }} />
    </label>
  {:else}
    <button class="search-btn" data-region={expanded ? "libx-search" : "lib-search"} aria-label="Search in Your Library" onclick={openSearch}>
      <Search size={16} />
    </button>
  {/if}
  <button class="sort" bind:this={sortBtn} data-region={expanded ? "libx-sort" : "lib-sort"} aria-haspopup="menu" aria-expanded={sortOpen}
    onclick={() => (sortOpen = !sortOpen)}>
    <span>{SORT_LABELS[library.prefs.sort]}</span>
    <ViewIcon size={16} />
  </button>
{/snippet}

<aside class:collapsed class:expanded data-region={expanded ? "libx-panel" : "library"}>
  {#if collapsed}
    <div class="rail-head" data-region="library-header">
      <button class="rail-open" aria-label="Open Your Library" title="Open Your Library" onclick={() => ui.setLibCollapsed(false)}>
        <Library size={24} strokeWidth={1.75} />
      </button>
      <button class="create" aria-label="Create" title="Create" data-region="lib-create" onclick={oncreate}><Plus size={16} /></button>
    </div>
    <div class="list rail" use:overlayScroll><LibraryList view="rail" /></div>
  {:else}
    <header data-region="library-header">
      <button class="title" aria-label="Collapse Your Library" title="Collapse Your Library" onclick={() => ui.setLibCollapsed(true)}>
        <h1 data-region={expanded ? "libx-title:text" : "lib-title:text"}>Your Library</h1>
      </button>
      <div class="actions">
        {#if expanded}
          <button class="create pill" aria-label="Create" data-region="libx-create" onclick={oncreate}><Plus size={16} /><span>Create</span></button>
        {:else}
          <button class="create" aria-label="Create" title="Create" data-region="lib-create" onclick={oncreate}><Plus size={16} /></button>
        {/if}
        <button class="round" data-region={expanded ? "libx-minimize" : "lib-expand"}
          aria-label={expanded ? "Minimize Your Library" : "Expand Your Library"} title={expanded ? "Minimize Your Library" : "Expand Your Library"}
          onclick={() => (ui.libExpanded = !ui.libExpanded)}>
          {#if expanded}<Minimize2 size={16} />{:else}<Maximize2 size={16} />{/if}
        </button>
      </div>
    </header>
    <div class="chips-row">
      <div class="chips" data-region={expanded ? "libx-chips:text" : "lib-chips:text"}><LibraryChips /></div>
      {#if expanded}<div class="tools right">{@render tools()}</div>{/if}
    </div>
    <div class="list" use:overlayScroll>
      {#if !expanded}<div class="tools-wrap"><div class="tools">{@render tools()}</div></div>{/if}
      <LibraryList view={expanded ? "cards" : library.prefs.view} />
    </div>
  {/if}
</aside>

{#if sortOpen && sortBtn}
  <SortMenu
    anchor={sortBtn}
    sorts={(Object.keys(SORT_LABELS) as LibrarySort[]).map((value) => ({ value, label: SORT_LABELS[value] }))}
    sort={library.prefs.sort}
    onsort={(sort) => library.setPrefs({ sort })}
    views={expanded ? [] : [
      { value: "compact" as const, label: "Compact", icon: AlignJustify },
      { value: "list" as const, label: "List", icon: List },
      { value: "grid" as const, label: "Grid", icon: LayoutGrid },
    ]}
    view={library.prefs.view}
    onview={(view) => library.setPrefs({ view })}
    onclose={() => (sortOpen = false)}
  />
{/if}

<style>
  /* Measured: header 59 px (padding 16/16/8), 35 px round buttons, 32 px chips 8 px below,
     search + sort row at 2/8 px padding, rows 64 px from 16 px in. Rail: 72 px wide, 64 px rows. */
  aside {
    grid-area: side;
    background: var(--panel);
    border-radius: var(--radius);
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
  }
  aside.expanded { grid-column: 1 / 3; z-index: 2; }
  header {
    display: flex; align-items: center; justify-content: space-between; gap: var(--sp-8);
    padding: var(--sp-16) var(--sp-16) var(--sp-8); height: 59px; flex: none;
  }
  .title { padding: 0 4px; height: 35px; color: var(--text-2); }
  .title h1 { margin: 0; font-size: var(--fs-md); line-height: var(--lh-md); font-weight: var(--fw-bold); color: var(--text); }
  .title:hover h1 { color: var(--text); }
  .actions { display: flex; align-items: center; gap: var(--sp-8); }
  .create, .round {
    display: flex; align-items: center; justify-content: center; gap: var(--sp-8);
    width: 35px; height: 35px; padding: 8px; border-radius: var(--radius-pill); color: var(--text-2);
  }
  .create { background: var(--elevated); }
  .create:hover { background: var(--hover); color: var(--text); transform: scale(var(--hover-scale)); }
  .create.pill { width: auto; padding: 8px 16px; color: var(--text); font-size: 13.33px; }
  .create.pill span { font-size: var(--fs-sm); line-height: var(--lh-sm); font-weight: var(--fw-bold); }
  .round:hover { color: var(--text); background: var(--elevated); }
  .chips-row { display: flex; align-items: center; justify-content: space-between; padding: var(--sp-8) var(--sp-16) 0; flex: none; }
  .expanded .chips-row { padding: 9px var(--sp-24) 0 var(--sp-16); }
  .chips { min-width: 0; }
  .list { overflow-y: auto; flex: 1; min-height: 0; padding: 0 var(--sp-8) var(--sp-8); margin-top: var(--sp-8); }
  .expanded .list { margin-top: 9px; padding: 0 var(--sp-8) var(--sp-8); }
  .tools-wrap { padding: 0 var(--sp-8) 0 0; margin-bottom: var(--sp-8); }
  .tools { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-16); padding: 2px var(--sp-8) 0; }
  .tools.right { padding: 0; gap: var(--sp-16); }
  .search-btn {
    width: 32px; height: 32px; padding: 8px; border-radius: 50%; display: grid; place-items: center;
    color: rgba(255, 255, 255, 0.7);
  }
  .search-btn:hover { background: var(--tinted); color: var(--text); }
  .lib-search {
    display: flex; align-items: center; gap: var(--sp-8); height: 32px; padding: 0 var(--sp-8);
    border-radius: var(--radius-sm); background: var(--tinted); color: var(--text-2); min-width: 0; flex: 1; max-width: 188px;
  }
  .lib-search input { flex: 1; min-width: 0; border: 0; outline: none; background: none; font-size: var(--fs-sm); color: var(--text); }
  .sort {
    display: flex; align-items: center; gap: var(--sp-8); height: 32px; padding: 4px 0; flex: none;
    border-radius: var(--radius-pill); color: var(--text-2); font-size: var(--fs-sm); line-height: var(--lh-sm); font-weight: var(--fw-bold);
  }
  .sort span { font-weight: var(--fw-regular); }
  .sort:hover { color: var(--text); }
  .rail-head { display: flex; flex-direction: column; align-items: center; gap: var(--sp-16); padding: var(--sp-16) var(--sp-16) var(--sp-8); }
  .rail-open { width: 32px; height: 32px; display: grid; place-items: center; color: var(--text-2); }
  .rail-open:hover { color: var(--text); }
  .list.rail { padding: 0 4px var(--sp-8); }
</style>
