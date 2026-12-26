<script lang="ts">
  import { Volume2 } from "@lucide/svelte";
  import { library } from "../lib/library.svelte";
  import { router, type Route } from "../lib/router.svelte";
  import { ui } from "../lib/ui.svelte";
  import { mergeLibrary, type LibraryItem } from "../lib/collections";
  import { searchLibrary, sortLibrary, type LibraryView } from "../lib/librarySort";
  import { imageFor } from "../lib/format";
  import { openItemMenu } from "../lib/itemMenu";
  import { LIKED } from "../../core/models";
  import { player } from "../lib/player.svelte";
  import Cover from "./Cover.svelte";
  import LikedArt from "./LikedArt.svelte";

  /** rail: covers only (collapsed); compact/list/grid: the sidebar views; cards: expanded library. */
  let { view }: { view: LibraryView | "rail" | "cards" } = $props();

  const items = $derived(
    sortLibrary(searchLibrary(mergeLibrary(library, library.filter), library.query), library.prefs.sort, library.recent),
  );
  const me = $derived(library.me?.display_name ?? library.me?.id ?? "");
  const liked: LibraryItem = $derived({
    kind: "playlist", id: "liked", uri: LIKED, name: "Liked Songs",
    subtitle: me ? `Playlist • ${me}` : "Playlist", images: [],
  });
  const showLiked = $derived(
    (library.filter === null || library.filter === "playlist") && searchLibrary([liked], library.query).length > 0,
  );
  const rows = $derived(showLiked ? [liked, ...items] : items);
  const emptyText: Record<string, string> = {
    playlist: "Playlists you create or follow show up here.",
    album: "Albums you save show up here.",
    artist: "Artists you follow show up here.",
  };

  const routeOf = (i: LibraryItem): Route => (i.id === "liked" ? { name: "liked" } : { name: i.kind, id: i.id });
  const isActive = (r: Route) => r.name === router.current.name && ("id" in r ? r.id : null) === ("id" in router.current ? router.current.id : null);
  const typeOf = (i: LibraryItem) => i.subtitle.split(" • ")[0];
  const iconOnly = $derived(view === "rail" || view === "grid");
  const cardSize = $derived(view === "cards" ? 155 : 48);
</script>

<ul class={view} data-region={view === "cards" ? "libx-grid" : undefined}>
  {#if library.loading && library.playlists.length === 0}
    {#each Array(6) as _}
      <li class="skeleton"><div class="sk-img"></div>{#if !iconOnly}<div class="sk-lines"><div></div><div></div></div>{/if}</li>
    {/each}
  {:else if library.error && library.playlists.length === 0 && !iconOnly}
    <li class="msg">Couldn't load your library. <button onclick={() => library.load()}>Try again</button></li>
  {:else if rows.length === 0 && !iconOnly}
    <li class="msg">{library.query ? `Couldn't find "${library.query}"` : emptyText[library.filter ?? "playlist"]}</li>
  {/if}
  {#each rows as item, i (item.uri)}
    {@const route = routeOf(item)}
    {@const first = i === 0}
    {@const round = item.kind === "artist"}
    {@const from = item.uri === player.state.contextUri}
    <li>
      <button
        class="row"
        class:active={isActive(route)}
        class:from
        title={iconOnly ? item.name : undefined}
        aria-label={iconOnly ? `${item.name}, ${item.subtitle}` : undefined}
        data-region={first ? (view === "cards" ? "libx-card" : "lib-row") : undefined}
        onclick={() => { ui.libExpanded = false; router.go(route); }}
        oncontextmenu={(e) => openItemMenu(e, item)}
      >
        {#if view !== "compact"}
          <span class="art" class:round data-region={first ? (view === "cards" ? "libx-card-image" : "lib-row-image") : undefined}>
            {#if item.id === "liked"}
              <LikedArt size={cardSize} radius={view === "cards" ? 6 : 4} />
            {:else}
              <Cover src={imageFor(item.images, cardSize)} size={cardSize} radius={round ? cardSize / 2 : view === "cards" ? 6 : 4} />
            {/if}
          </span>
        {/if}
        {#if !iconOnly}
          <span class="text">
            <span class="name ellipsis" data-region={first ? (view === "cards" ? "libx-card-title:text" : "lib-row-title:text") : undefined}>{item.name}</span>
            {#if view === "compact"}
              <span class="meta ellipsis">• {typeOf(item)}</span>
            {:else}
              <span class="meta ellipsis" data-region={first ? (view === "cards" ? "libx-card-subtitle:text" : "lib-row-subtitle:text") : undefined}>{item.subtitle}</span>
            {/if}
          </span>
          {#if from && player.state.playing && view !== "cards"}<span class="playing" role="img" aria-label="Playing"><Volume2 size={16} /></span>{/if}
        {/if}
      </button>
    </li>
  {/each}
</ul>

<style>
  ul { list-style: none; margin: 0; padding: 0; }
  .row {
    width: 100%; display: flex; gap: var(--sp-8) var(--sp-12); align-items: center;
    padding: var(--sp-8); border-radius: var(--radius-card); text-align: left;
  }
  .row:hover { background: var(--tinted); }
  .row.active { background: var(--tinted-hover); }
  .art { flex: none; display: block; }
  .text { display: flex; flex-direction: column; min-width: 0; }
  .name { font-size: var(--fs-md); line-height: var(--lh-md); font-weight: var(--fw-medium); color: var(--text); }
  .from .name { color: var(--accent-hover); }
  .playing { flex: none; margin-left: auto; padding-right: var(--sp-4); display: grid; color: var(--accent-hover); }
  .meta { font-size: var(--fs-sm); line-height: var(--lh-sm); color: var(--text-2); }
  /* Rows scrolled out of view cost nothing. That clips what they draw to their own box, so the focus outline goes inside. */
  .list li, .compact li { content-visibility: auto; contain-intrinsic-size: auto 64px; }
  .compact li { contain-intrinsic-height: auto var(--row-h-compact); }
  .list .row:focus-visible, .compact .row:focus-visible { outline-offset: -2px; }
  /* Compact: one 32 px line, "Name • Type". */
  .compact .row { height: var(--row-h-compact); padding: 0 var(--sp-8); }
  .compact .text { flex-direction: row; gap: var(--sp-4); align-items: baseline; }
  .compact .name { font-size: var(--fs-sm); line-height: var(--lh-sm); flex: 0 1 auto; }
  .compact .meta { flex: none; }
  /* Rail: covers only. */
  .rail .row { justify-content: center; }
  /* Sidebar grid: covers only, several per row. */
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(64px, 1fr)); }
  .grid .row { justify-content: center; }
  /* Expanded library: cards. */
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(176px, 1fr)); }
  .cards .row { flex-direction: column; align-items: stretch; gap: 0; padding: var(--card-pad); }
  .cards .art :global(img), .cards .art :global(.liked), .cards .art :global(.ph) { width: 100% !important; height: auto !important; aspect-ratio: 1; }
  .cards .art { border-radius: var(--radius-card); overflow: hidden; }
  .cards .art.round { border-radius: 50%; }
  .cards .text { padding-top: var(--sp-8); gap: var(--sp-2); }
  .msg { padding: 12px; color: var(--text-2); line-height: 1.5; font-size: var(--fs-sm); }
  .msg button { text-decoration: underline; }
  .skeleton { display: flex; gap: 12px; padding: 8px; }
  .rail .skeleton { justify-content: center; }
  .sk-img { width: 48px; height: 48px; border-radius: 4px; background: var(--elevated); flex: none; }
  .sk-lines { flex: 1; display: flex; flex-direction: column; justify-content: center; gap: 8px; }
  .sk-lines div { height: 10px; border-radius: 5px; background: var(--elevated); width: 70%; }
  .sk-lines div + div { width: 40%; }
</style>
