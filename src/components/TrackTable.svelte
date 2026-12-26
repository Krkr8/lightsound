<script lang="ts">
  import { tick, untrack } from "svelte";
  import { Clock3, Play, Pause, Ellipsis } from "@lucide/svelte";
  import type { Track } from "../lib/ipc";
  import { player } from "../lib/player.svelte";
  import { likes } from "../lib/likes.svelte";
  import { addOrSave, goToUri, openSongMenu, openSongMenuAt, saveLabel } from "../lib/actions";
  import type { MenuItem } from "../lib/menu.svelte";
  import { RowDrag } from "../lib/rowDrag.svelte";
  import { NONE, select, selectAll, type Selection } from "../lib/selection";
  import { formatAddedAt, formatDuration, imageFor } from "../lib/format";
  import { trackColumns } from "../lib/layout";
  import { visibleRange } from "../lib/virtualRows";
  import Cover from "./Cover.svelte";
  import ArtistLinks from "./ArtistLinks.svelte";
  import SavedIcon from "./SavedIcon.svelte";

  let {
    tracks,
    onplay,
    ontoggle,
    showAlbum = true,
    showCover = true,
    showAdded = false,
    showHeader = true,
    showArtists = true,
    showNumber = true,
    addedAt = [],
    startIndex = 0,
    view = "list",
    regions = false,
    extra,
    extraLabel = "",
    songMenu,
    onmove,
    mark,
  }: {
    tracks: Track[];
    onplay: (t: Track) => void;
    ontoggle: () => void;
    showAlbum?: boolean;
    showCover?: boolean;
    showAdded?: boolean;
    showHeader?: boolean;
    showArtists?: boolean;
    /** Without the number column, the play button sits over the cover on hover. */
    showNumber?: boolean;
    /** ISO dates parallel to `tracks`, for the "Date added" column. */
    addedAt?: string[];
    /** Number shown on the first row minus one. */
    startIndex?: number;
    /** "compact": 32 px rows, no covers, artists on the title line. */
    view?: "list" | "compact";
    /** Mark the header and first row for tools/measure. */
    regions?: boolean;
    /** Text for a middle column instead of album/date (e.g. play counts); not shown when narrow. */
    extra?: (t: Track) => string;
    extraLabel?: string;
    /** Entries this page adds to the menu of the picked songs. */
    songMenu?: (songs: Track[]) => MenuItem[];
    /** Songs can be put in another order: a row was dragged (or moved with Alt and the arrow keys) to another place. */
    onmove?: (from: number, to: number) => void;
    /** A song to pick and scroll to when the list is first shown, by URI. */
    mark?: string;
  } = $props();

  let sel = $state.raw<Selection>(NONE);
  // Rows are picked by number: another order or a search ends that, more songs at the end don't.
  let before: Track[] = [];
  $effect.pre(() => {
    const now = tracks;
    untrack(() => {
      if (![...sel.picked].every((i) => now[i]?.uri === before[i]?.uri)) sel = NONE;
      before = now;
    });
  });
  const picked = () => [...sel.picked].sort((a, b) => a - b).map((i) => tracks[i]);
  /** The songs a menu on row `i` is for: all that are picked, if it is one of them. */
  function menuSongs(i: number): Track[] {
    if (!sel.picked.has(i)) sel = select(NONE, i);
    return picked();
  }
  const more = (songs: Track[]) => songMenu && (() => songMenu(songs));
  let width = $state(762);

  // Long lists (Liked Songs, big playlists) render only the rows on screen, between two spacers.
  // Short ones (albums, top tracks, search) render everything.
  const VIRTUAL_MIN = 100;
  const OVERSCAN = 8;
  /** The bar at the top of a page without a table header under it, and the room kept below a row reached by keyboard. */
  const STICKY = 64;
  const EDGE = 16;
  let table = $state<HTMLDivElement | null>(null);
  let topSpacer = $state<HTMLDivElement | null>(null);
  let rowHeight = $state(0);
  let viewport = $state({ scrollTop: 0, height: 0, tableTop: 0 });
  const virtual = $derived(tracks.length >= VIRTUAL_MIN);

  // Row height comes from the CSS tokens.
  $effect(() => {
    const name = view === "compact" ? "--row-h-compact" : "--row-h";
    if (table) rowHeight = parseFloat(getComputedStyle(table).getPropertyValue(name)) || 0;
  });

  let measure: () => void = () => {};
  function scrollParent(el: HTMLElement): HTMLElement {
    for (let e = el.parentElement; e; e = e.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(e).overflowY)) return e;
    }
    return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
  }

  // The page scrolls, not the table: follow the nearest scrolling ancestor.
  $effect(() => {
    if (!virtual || !table) return;
    const scroller = scrollParent(table);
    const root = scroller === document.scrollingElement;
    measure = () => {
      if (!topSpacer) return;
      const top = root ? 0 : scroller.getBoundingClientRect().top;
      viewport = {
        scrollTop: scroller.scrollTop,
        height: root ? window.innerHeight : scroller.clientHeight,
        tableTop: topSpacer.getBoundingClientRect().top - top + scroller.scrollTop,
      };
    };
    measure();
    const target = root ? window : scroller;
    target.addEventListener("scroll", measure, { passive: true });
    const resize = new ResizeObserver(measure);
    resize.observe(scroller);
    resize.observe(table);
    return () => {
      target.removeEventListener("scroll", measure);
      resize.disconnect();
    };
  });

  // Until the effect above has read the token, use its default (tokens.css), so a freshly
  // mounted long list doesn't render every row once.
  const pitch = $derived(rowHeight || (view === "compact" ? 32 : 56));
  const range = $derived(
    virtual
      ? visibleRange({ ...viewport, viewportHeight: viewport.height, rowHeight: pitch, count: tracks.length, overscan: OVERSCAN })
      : { start: 0, end: tracks.length, padTop: 0, padBottom: 0 },
  );

  // The list is one Tab stop: the arrow keys move between its songs, and Tab then reaches the
  // buttons of that song only. `at` is the song they stand on; while it isn't rendered, one on screen stands in.
  let at = $state(0);
  const stop = $derived.by(() => {
    const { start, end } = range;
    if (at >= start && at < end) return at;
    return at < start ? Math.min(start + OVERSCAN, end - 1) : Math.max(end - 1 - OVERSCAN, start);
  });
  const rowAt = (i: number) => table?.querySelector<HTMLElement>(`[aria-rowindex="${headerRows + i + 1}"]`);
  // Coming from a link to a song: that one is picked and in view.
  let marked = false;
  $effect(() => {
    const i = mark && !marked ? tracks.findIndex((t) => t.uri === mark) : -1;
    if (i < 0) return;
    marked = true;
    untrack(() => { sel = select(NONE, i); at = i; void tick().then(() => rowAt(i)?.scrollIntoView({ block: "center" })); });
  });

  const drag = new RowDrag({
    table: () => table,
    scroller: () => scrollParent(table!),
    top: () => topSpacer!.getBoundingClientRect().top,
    rowHeight: () => pitch,
    count: () => tracks.length,
    drop: (from, to) => move(from, to),
  });
  $effect(() => drag.stop);
  let said = $state("");
  /** The focus goes along: the row is drawn anew at its place. */
  function move(from: number, to: number) {
    const name = tracks[from].name;
    onmove?.(from, to);
    before = tracks; // the picked row moved along
    sel = select(NONE, to);
    said = `${name}, position ${to + 1} of ${tracks.length}`;
    void tick().then(() => moveTo(to));
  }

  async function moveTo(i: number) {
    if (!table) return;
    at = i;
    const scroller = scrollParent(table);
    if (i < range.start || i >= range.end) {
      scroller.scrollTop = viewport.tableTop + i * pitch - viewport.height / 2;
      measure();
      await tick();
    }
    const row = rowAt(i);
    if (!row) return;
    row.focus({ preventScroll: true });
    // Clear of the bars that stick to the top (scrollIntoView doesn't mind them).
    const page = scroller.getBoundingClientRect();
    const top = table.querySelector(".head")?.getBoundingClientRect().bottom ?? page.top + STICKY;
    const { top: y, bottom } = row.getBoundingClientRect();
    if (y < top) scroller.scrollTop -= top - y;
    else if (bottom > page.bottom - EDGE) scroller.scrollTop += bottom - page.bottom + EDGE;
  }
  function tableKey(e: KeyboardEvent) {
    if (!tracks.length || !table) return;
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === "Escape" && (drag.now || sel.picked.size)) {
      if (drag.now) drag.stop();
      else sel = NONE;
      return;
    }
    if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "a") {
      e.preventDefault();
      sel = selectAll(tracks.length);
      return;
    }
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    const to1 = stop + step;
    if (e.altKey && step && !mod && !e.shiftKey && onmove) {
      e.preventDefault();
      if (to1 < 0 || to1 >= tracks.length) return;
      move(stop, to1);
      return;
    }
    if (e.shiftKey && step && !mod && !e.altKey) {
      e.preventDefault();
      if (to1 < 0 || to1 >= tracks.length) return;
      sel = select(sel.anchor === null ? select(NONE, stop) : sel, to1, { shift: true });
      void moveTo(to1);
      return;
    }
    if (mod || e.altKey || e.shiftKey) return;
    const screen = Math.max(1, Math.floor(scrollParent(table).clientHeight / pitch) - 3);
    const to = { ArrowDown: stop + 1, ArrowUp: stop - 1, PageDown: stop + screen, PageUp: stop - screen, Home: 0, End: tracks.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    void moveTo(Math.min(Math.max(to, 0), tracks.length - 1));
  }

  // A focused row that scrolls out of the rendered range would be removed and focus would fall
  // to the page. Hand it to the grid first, so Tab carries on from the rows on screen.
  $effect.pre(() => {
    const { start, end } = range;
    const active = document.activeElement;
    if (!virtual || !table || !(active instanceof HTMLElement) || !table.contains(active)) return;
    const row = active.closest<HTMLElement>(".row:not(.head)");
    if (!row) return;
    const i = Number(row.getAttribute("aria-rowindex")) - headerRows - 1;
    if (i < start || i >= end) table.focus({ preventScroll: true });
  });
  const shown = $derived(virtual ? tracks.slice(range.start, range.end) : tracks);
  const headerRows = $derived(showHeader ? 1 : 0);

  const playable = (t: Track) => !t.is_local && t.is_playable !== false && !!t.id;

  // Ask which of these songs are liked (batched with every other table on screen).
  $effect(() => {
    const uris = tracks.filter((t) => !t.is_local).map((t) => t.uri);
    untrack(() => likes.ensure(uris));
  });

  const cols = $derived(trackColumns(width, { album: showAlbum || !!extra, added: showAdded }));
  const template = $derived(showNumber ? cols.template : cols.template.replace(/^16px /, ""));
  const compact = $derived(view === "compact");
  const cover = $derived(showCover && !compact);
  const r = (name: string, i = 0) => (regions && i === 0 ? name : undefined);

  function rowKey(e: KeyboardEvent, t: Track, i: number, ok: boolean) {
    // Enter on one of the row's buttons presses that button.
    if (e.key === "Enter" && ok && e.target === e.currentTarget) onplay(t);
    else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault();
      const songs = menuSongs(i);
      openSongMenuAt(e.currentTarget as HTMLElement, songs, more(songs));
    }
  }
</script>

<svelte:window onblur={drag.stop} />

<div class="table" class:compact class:dragging={drag.now} role="grid" tabindex="-1" aria-rowcount={tracks.length + headerRows} aria-label="Songs"
  aria-multiselectable="true" onpointermove={(e) => drag.move(e)} onpointerup={(e) => drag.up(e)} onpointercancel={drag.stop}
  bind:clientWidth={width} bind:this={table} onkeydown={tableKey}>
  {#if showHeader}
    <div class="row head" role="row" aria-rowindex={1} style:grid-template-columns={template} data-region={r("tl-header")}>
      {#if showNumber}<span class="num" role="columnheader" data-region={r("tl-head-index")}>#</span>{/if}
      <span role="columnheader"><span data-region={r("tl-head-title:text")}>Title</span></span>
      {#if cols.album}<span role="columnheader">{extra ? extraLabel : "Album"}</span>{/if}
      {#if cols.added}<span role="columnheader">Date added</span>{/if}
      <span class="last" role="columnheader" aria-label="Duration"><span class="clock" data-region={r("tl-head-duration")}><Clock3 size={16} /></span></span>
    </div>
  {/if}
  <div class="spacer" aria-hidden="true" bind:this={topSpacer} style:height="{range.padTop}px"></div>
  {#each shown as t, j (t.uri + (range.start + j))}
    {@const i = range.start + j}
    {@const current = player.state.trackUri === t.uri}
    {@const ok = playable(t)}
    {@const liked = likes.has(t.uri)}
    {@const tab = i === stop ? 0 : -1}
    <div
      class="row"
      class:current
      class:selected={sel.picked.has(i)}
      class:held={drag.now?.from === i}
      class:disabled={!ok}
      role="row"
      aria-rowindex={headerRows + i + 1}
      aria-selected={sel.picked.has(i)}
      tabindex={tab}
      onfocusin={() => (at = i)}
      style:grid-template-columns={template}
      title={ok ? "" : "This song can't be played here"}
      data-region={r("row", i)}
      onclick={(e) => (sel = select(sel, i, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey }))}
      onpointerdown={(e) => { if (onmove) drag.down(e, i); }}
      ondblclick={() => ok && onplay(t)}
      onkeydown={(e) => rowKey(e, t, i, ok)}
      oncontextmenu={(e) => { const songs = menuSongs(i); openSongMenu(e, songs, more(songs)); }}
    >
      {#snippet playButton()}
        <button class="hover-play" tabindex={tab} aria-label={current && player.state.playing ? "Pause" : `Play ${t.name}`} disabled={!ok}
          onclick={(e) => { e.stopPropagation(); if (current) ontoggle(); else onplay(t); }} ondblclick={(e) => e.stopPropagation()}>
          {#if current && player.state.playing}<Pause size={16} fill="currentColor" />{:else}<Play size={16} fill="currentColor" />{/if}
        </button>
      {/snippet}
      {#if showNumber}
        <span class="num" role="gridcell" data-region={r("row-index", i)}><span class="n">{startIndex + i + 1}</span>{@render playButton()}</span>
      {/if}
      <span class="title-cell" role="gridcell" data-region={r("row-main", i)}>
        {#if cover}
          <span class="cover" class:with-play={!showNumber} data-region={r("row-cover", i)}>
            <Cover src={imageFor(t.album?.images, 40)} size={40} />
            {#if !showNumber}{@render playButton()}{/if}
          </span>
        {/if}
        <span class="text">
          <span class="name ellipsis" data-region={r("row-title:text", i)}>{t.name}</span>
          {#if showArtists || t.explicit}
            <span class="artists ellipsis" data-region={r("row-artist:text", i)}>
              {#if t.explicit}<span class="e" title="Explicit">E</span>{/if}{#if showArtists}<ArtistLinks artists={t.artists} tabindex={tab} />{/if}
            </span>
          {/if}
        </span>
      </span>
      {#if cols.album}
        <span class="muted" role="gridcell" data-region={r("row-col3", i)}>
          {#if extra}<span class="ellipsis">{extra(t)}</span>
          {:else if t.album?.uri}
            <button class="link" tabindex={tab} onclick={(e) => { e.stopPropagation(); goToUri(t.album?.uri); }} ondblclick={(e) => e.stopPropagation()}>{t.album.name}</button>
          {:else}<span class="ellipsis">{t.album?.name ?? ""}</span>{/if}
        </span>
      {/if}
      {#if cols.added}<span class="muted" role="gridcell" data-region={r("row-col4", i)}><span class="ellipsis">{addedAt[i] ? formatAddedAt(addedAt[i]) : ""}</span></span>{/if}
      <span class="last" role="gridcell" data-region={r("row-last", i)}>
        {#if !t.is_local}
          <button class="add" class:on={liked} tabindex={tab} aria-label={saveLabel(t.uri, liked)}
            onclick={(e) => { e.stopPropagation(); addOrSave(t.uri, e.currentTarget); }} ondblclick={(e) => e.stopPropagation()}>
            <SavedIcon saved={liked} />
          </button>
        {/if}
        <span class="dur" data-region={r("row-duration:text", i)}>{formatDuration(t.duration_ms)}</span>
        <button class="more" tabindex={tab} aria-label="More options for {t.name}"
          onclick={(e) => { e.stopPropagation(); const songs = menuSongs(i); openSongMenuAt(e.currentTarget, songs, more(songs)); }} ondblclick={(e) => e.stopPropagation()}>
          <Ellipsis size={16} />
        </button>
      </span>
    </div>
  {/each}
  <div class="spacer" aria-hidden="true" style:height="{range.padBottom}px"></div>
  {#if drag.now && topSpacer}
    <div class="drop" aria-hidden="true" style:top="{topSpacer.offsetTop + drag.now.gap * pitch - 1}px"></div>
    <div class="ghost ellipsis" aria-hidden="true" style:left="{drag.now.x + 12}px" style:top="{drag.now.y + 8}px">{tracks[drag.now.from]?.name}</div>
  {/if}
</div>
{#if onmove}<span class="sr" role="status">{said}</span>{/if}

<style>
  /* Measured: rows 56 px (compact 32), 16 px padding and gaps, 1 px transparent borders, 4 px radius;
     columns 16px | 4fr | 2fr | 2fr | minmax(120px, 1fr); last cell = add (16) · duration · more (16). */
  .table { position: relative; margin: 0 var(--spacing, 24px); padding-bottom: var(--sp-24); border: 1px solid transparent; }
  .table:focus { outline: none; } /* focus only lands here when a focused row scrolls away */
  .row {
    display: grid; gap: var(--sp-16); align-items: center;
    height: var(--row-h); padding: 0 var(--sp-16);
    border: 1px solid transparent; border-radius: var(--radius-sm); outline: none;
  }
  .compact .row { height: var(--row-h-compact); }
  .row.head {
    height: 37px; color: var(--text-2);
    border: 0; border-bottom: 1px solid var(--divider); border-radius: 0; margin: 0 0 calc(var(--spacing, 20px) - 8px);
    position: sticky; top: var(--entity-topbar-h); z-index: 2;
  }
  .head > [role="columnheader"] { align-self: stretch; display: flex; align-items: center; min-width: 0; }
  .head > [role="columnheader"] > span, .head > [role="columnheader"]:not(.num) { font-size: var(--fs-sm); line-height: var(--lh-sm); }
  .head > .num { justify-self: end; width: auto; }
  .row:not(.head) > [role="gridcell"] { align-self: stretch; display: flex; align-items: center; min-width: 0; }
  :global(.page[data-stuck="true"]) .row.head {
    background: var(--elevated); margin-left: calc(-1 * var(--spacing) - 1px); margin-right: calc(-1 * var(--spacing) - 1px);
    padding: 0 calc(var(--spacing) + 17px);
  }
  .row:not(.head):hover, .row:focus-visible { background: var(--tinted); }
  .row.selected { background: rgba(255, 255, 255, 0.3); }
  .row.disabled, .row.held { opacity: 0.4; }
  .dragging { cursor: grabbing; }
  .dragging .row { pointer-events: none; }
  .drop { position: absolute; left: 0; right: 0; height: 2px; border-radius: 1px; background: var(--accent); pointer-events: none; }
  .ghost {
    position: fixed; z-index: 60; max-width: 260px; padding: 6px 12px; border-radius: var(--radius-sm); background: #282828; color: var(--text);
    font-size: var(--fs-sm); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5); pointer-events: none;
  }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .num {
    width: 16px; justify-content: center; position: relative;
    color: var(--text-2); font-size: var(--fs-md); line-height: var(--lh-md); font-variant-numeric: tabular-nums;
  }
  .head .num { font-size: var(--fs-md); }
  .hover-play { display: none; color: var(--text); }
  .row:not(.head):not(.disabled):hover .n { display: none; }
  .row:not(.head):not(.disabled):hover .hover-play { display: grid; place-items: center; }
  .row.current .n, .row.current .name { color: var(--accent-hover); }
  .cover { position: relative; flex: none; display: block; width: 40px; height: 40px; border-radius: var(--radius-sm); overflow: hidden; }
  .with-play .hover-play { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.5); }
  .title-cell { display: flex; gap: var(--sp-12); align-items: center; min-width: 0; align-self: stretch; }
  .text { display: flex; flex-direction: column; min-width: 0; }
  .compact .text { flex-direction: row; align-items: baseline; gap: var(--sp-8); }
  .name { font-size: var(--fs-md); line-height: var(--lh-md); font-weight: var(--fw-medium); color: var(--text); }
  .artists { font-size: var(--fs-sm); line-height: var(--lh-sm); color: var(--text-2); }
  .row:hover .artists, .row:hover .muted, .row.selected .artists, .row.selected .muted, .row.selected .dur { color: var(--text); }
  .e {
    display: inline-grid; place-items: center; width: 16px; height: 16px; margin-right: 6px;
    border-radius: 2px; background: var(--text-2); color: #000; font-size: 9px; font-weight: 700; vertical-align: 1px;
  }
  .muted { color: var(--text-2); }
  .muted, .muted .link { font-size: var(--fs-sm); line-height: var(--lh-sm); }
  [role="gridcell"].muted { font-size: var(--fs-md); }
  [role="gridcell"].muted > :global(*) { font-size: var(--fs-sm); }
  .link { font-size: inherit; color: inherit; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
  .link:hover { text-decoration: underline; }
  .last { display: flex; align-items: center; justify-content: flex-end; }
  .head .last { padding-right: 31px; }
  .clock { display: grid; }
  .add, .more { flex: none; display: grid; place-items: center; width: 16px; height: 32px; color: var(--text-2); opacity: 0; }
  .add { margin-right: var(--sp-12); }
  .add.on { opacity: 1; }
  .add:hover, .more:hover { color: var(--text); transform: scale(var(--hover-scale)); }
  .row:hover .add, .row:hover .more, .row:focus-within .add, .row:focus-within .more { opacity: 1; }
  .dur {
    min-width: 46px; margin-right: var(--sp-12); text-align: right;
    font-size: var(--fs-sm); line-height: var(--lh-sm); color: var(--text-2); font-variant-numeric: tabular-nums;
  }
</style>
