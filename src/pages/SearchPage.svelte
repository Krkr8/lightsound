<script lang="ts">
  import { untrack } from "svelte";
  import { Play, Search } from "@lucide/svelte";
  import { api, type Paging, type SearchResults, type SearchType } from "../lib/ipc";
  import { latestOnly } from "../lib/async";
  import { nextOffset, pickTopResult } from "../lib/collections";
  import { imageFor, joinArtists, releaseYear } from "../lib/format";
  import { playInAlbum, run } from "../lib/actions";
  import { albumItem, artistItem, playlistItem } from "../lib/itemMenu";
  import { router } from "../lib/router.svelte";
  import { likes } from "../lib/likes.svelte";
  import { notify } from "../lib/notify.svelte";
  import Cover from "../components/Cover.svelte";
  import Card from "../components/Card.svelte";
  import CardGrid from "../components/CardGrid.svelte";
  import Chips from "../components/Chips.svelte";
  import Shelf from "../components/Shelf.svelte";
  import TrackTable from "../components/TrackTable.svelte";
  import ArtistLinks from "../components/ArtistLinks.svelte";
  import ResultRow from "../components/ResultRow.svelte";
  import { overlayScroll } from "../lib/scrollbar";
  import { keepScroll } from "../lib/keepScroll";
  import { entityHeader } from "../lib/layout";
  import { ui } from "../lib/ui.svelte";

  let { q }: { q: string } = $props();

  type Tab = "all" | SearchType;
  const TABS: { value: Tab; label: string }[] = [
    { value: "all", label: "All" },
    { value: "track", label: "Songs" },
    { value: "artist", label: "Artists" },
    { value: "album", label: "Albums" },
    { value: "playlist", label: "Playlists" },
  ];
  const ALL: SearchType[] = ["track", "artist", "album", "playlist"];
  const KEY = { track: "tracks", artist: "artists", album: "albums", playlist: "playlists" } as const;

  /** What this visit had found, for coming back to it. */
  interface Visit { q: string; results: SearchResults; tab: Tab }
  const back = router.entry.kept.get("search") as Visit | undefined;

  let tab = $state<Tab>(back?.tab ?? "all");
  /** Results for `shownQ`. The first page of every type comes from one request; tabs reuse it. */
  let results = $state.raw<SearchResults | null>(back?.results ?? null);
  let shownQ = $state(back?.q ?? "");
  let loading = $state(false);
  let loadingMore = $state(false);
  let error = $state<string | null>(null);

  // Typing fast fires overlapping requests; only the newest query's answer is shown.
  const searchAll = latestOnly(
    (query: string) => api.search(query, ALL, 0),
    (r, query) => {
      results = r;
      shownQ = query;
      loading = false;
      error = null;
    },
    (e) => {
      error = String(e);
      loading = false;
    },
  );

  const searchMore = latestOnly(
    (query: string, type: SearchType, offset: number) => api.search(query, [type], offset),
    (r, query, type) => {
      loadingMore = false;
      if (!results || query !== shownQ) return;
      results = appendPage(results, type, r[KEY[type]] as Paging<never> | null);
    },
    (e) => {
      loadingMore = false;
      notify.error(e);
    },
  );

  function appendPage(base: SearchResults, type: SearchType, more: Paging<never> | null): SearchResults {
    const key = KEY[type];
    const current = base[key] as Paging<unknown> | null;
    if (!current || !more) return base;
    return { ...base, [key]: { ...more, items: [...current.items, ...more.items] } };
  }

  $effect(() => {
    const { route, kept } = router.entry;
    if (results && route.name === "search" && route.q.trim() === shownQ) kept.set("search", { q: shownQ, results, tab } satisfies Visit);
  });

  // Re-run only when the query changes.
  $effect(() => {
    const query = q.trim();
    untrack(() => {
      searchMore.cancel();
      loadingMore = false;
      if (!query) {
        searchAll.cancel();
        results = null;
        shownQ = "";
        loading = false;
        error = null;
        return;
      }
      if (results && query === shownQ) {
        searchAll.cancel();
        loading = false;
        return;
      }
      loading = true;
      searchAll(query);
    });
  });

  function showMore(type: SearchType) {
    const page = results?.[KEY[type]] as Paging<unknown> | null | undefined;
    const offset = page ? nextOffset(page) : null;
    if (offset === null || loadingMore) return;
    loadingMore = true;
    searchMore(shownQ, type, offset);
  }

  const tracks = $derived(results?.tracks?.items ?? []);
  const artists = $derived(results?.artists?.items ?? []);
  const albums = $derived(results?.albums?.items ?? []);
  const playlists = $derived(results?.playlists?.items ?? []);
  // The hearts in the "All" list; the Songs table asks for its own.
  $effect(() => {
    const uris = tracks.filter((t) => !t.is_local).map((t) => t.uri);
    untrack(() => likes.ensure(uris));
  });
  const empty = $derived(results !== null && !tracks.length && !artists.length && !albums.length && !playlists.length);
  const top = $derived(results ? pickTopResult(results, shownQ) : null);
  const hasMore = (type: SearchType) => {
    const page = results?.[KEY[type]] as Paging<unknown> | null | undefined;
    return !!page && nextOffset(page) !== null;
  };

  const toggle = () => run(api.togglePlay());
  const spacing = $derived(entityHeader(ui.widths.main, ui.windowHeight).spacing);
</script>

<div class="page" use:overlayScroll use:keepScroll={router.entry} style:--spacing="{spacing}px" style:--home-pad-x="{spacing}px">
  {#if !q.trim()}
    <div class="center">
      <Search size={48} />
      <h2>Search for songs, artists, albums and playlists</h2>
      <p>Start typing in the box above.</p>
    </div>
  {:else}
    <div class="tabs">
      <div class="chipwrap" data-region="search-chips">
        <Chips label="Result type" region="search-chip" innerRegion="search-chip-inner" options={TABS} value={tab} onchange={(v) => (tab = v ?? "all")} />
      </div>
    </div>

    <div class="body" class:stale={loading && results !== null}>
      {#if error && !results}
        <div class="center">
          <h2>Couldn't search right now</h2>
          <p>{error.replace(/^Error: /, "")}</p>
        </div>
      {:else if !results}
        <p class="hint">Searching…</p>
      {:else if empty}
        <div class="center">
          <h2>No results found for "{shownQ}"</h2>
          <p>Check the spelling, or try fewer or different words.</p>
        </div>
      {:else if tab === "all"}
        {#if top}
          <div class="top">
            {#if top.kind === "artist"}
              {@const a = top.artist}
              <ResultRow big round region="search-top" image={imageFor(a.images, 72)} title={a.name}
                onclick={() => router.go({ name: "artist", id: a.id })} onplay={() => run(api.playContext(a.uri))}
                item={artistItem(a)}>
                {#snippet subtitle()}Artist{/snippet}
              </ResultRow>
            {:else}
              {@const t = top.track}
              <ResultRow big track={t} region="search-top" image={imageFor(t.album?.images, 72)} title={t.name}
                onclick={() => t.album?.id && router.go({ name: "album", id: t.album.id })} onplay={() => playInAlbum(t)}>
                {#snippet subtitle()}Song • <ArtistLinks artists={t.artists} />{/snippet}
              </ResultRow>
            {/if}
          </div>
        {/if}

        {#if playlists.length}
          <Shelf title="Playlists" carousel flush region="search-shelf" onshowall={() => (tab = "playlist")}>
            {#each playlists as pl, i (pl.id)}
              <Card title={pl.name} subtitle={`By ${pl.owner.display_name ?? pl.owner.id}`} image={imageFor(pl.images, 200)}
                region={i === 0 ? "search-card" : undefined}
                onclick={() => router.go({ name: "playlist", id: pl.id })} onplay={() => run(api.playContext(pl.uri))}
                item={playlistItem(pl)} />
            {/each}
          </Shelf>
        {/if}

        {#if tracks.length}
          <div class="rows" role="list" aria-label="Songs">
            {#each tracks as t, i (t.uri)}
              <ResultRow region={i === 0 ? "search-row" : undefined} image={imageFor(t.album?.images, 48)} title={t.name}
                pill="Song" track={t} onclick={() => playInAlbum(t)} onplay={() => playInAlbum(t)}>
                {#snippet subtitle()}Song • <ArtistLinks artists={t.artists} />{/snippet}
              </ResultRow>
            {/each}
          </div>
        {/if}

        {#if artists.length}
          <Shelf title="Artists" carousel flush onshowall={() => (tab = "artist")}>
            {#each artists as a (a.id)}
              <Card title={a.name} subtitle="Artist" image={imageFor(a.images, 200)} round
                onclick={() => router.go({ name: "artist", id: a.id })} onplay={() => run(api.playContext(a.uri))}
                item={artistItem(a)} />
            {/each}
          </Shelf>
        {/if}
        {#if albums.length}
          <Shelf title="Albums" carousel flush onshowall={() => (tab = "album")}>
            {#each albums as al (al.id)}
              <Card title={al.name} subtitle={`${releaseYear(al.release_date)} • ${joinArtists(al.artists)}`} image={imageFor(al.images, 200)}
                onclick={() => router.go({ name: "album", id: al.id })} onplay={() => run(api.playContext(al.uri))}
                item={albumItem(al)} />
            {/each}
          </Shelf>
        {/if}
      {:else}
        {#if tab === "track"}
          {#if tracks.length}
            <div class="flush">
              <TrackTable {tracks} onplay={playInAlbum} ontoggle={toggle} />
            </div>
          {/if}
        {:else if tab === "artist"}
          <CardGrid label="Artists">
            {#each artists as a (a.id)}
              <Card title={a.name} subtitle="Artist" image={imageFor(a.images, 200)} round
                onclick={() => router.go({ name: "artist", id: a.id })} onplay={() => run(api.playContext(a.uri))}
                item={artistItem(a)} />
            {/each}
          </CardGrid>
        {:else if tab === "album"}
          <CardGrid label="Albums">
            {#each albums as al (al.id)}
              <Card title={al.name} subtitle={`${releaseYear(al.release_date)} • ${joinArtists(al.artists)}`} image={imageFor(al.images, 200)}
                onclick={() => router.go({ name: "album", id: al.id })} onplay={() => run(api.playContext(al.uri))}
                item={albumItem(al)} />
            {/each}
          </CardGrid>
        {:else}
          <CardGrid label="Playlists">
            {#each playlists as pl (pl.id)}
              <Card title={pl.name} subtitle={`By ${pl.owner.display_name ?? pl.owner.id}`} image={imageFor(pl.images, 200)}
                onclick={() => router.go({ name: "playlist", id: pl.id })} onplay={() => run(api.playContext(pl.uri))}
                item={playlistItem(pl)} />
            {/each}
          </CardGrid>
        {/if}
        {@const count = { track: tracks.length, artist: artists.length, album: albums.length, playlist: playlists.length }[tab]}
        {#if count === 0}
          <p class="hint">No {TABS.find((t) => t.value === tab)?.label.toLowerCase()} found for "{shownQ}".</p>
        {:else if hasMore(tab)}
          <div class="more"><button class="more-btn" disabled={loadingMore} onclick={() => showMore(tab as SearchType)}>
            {loadingMore ? "Loading…" : "Show more"}
          </button></div>
        {/if}
      {/if}
    </div>
  {/if}
</div>

<style>
  /* Measured: content spacing on the sides; chips 16 px from the top; top result 16 px under them
     (104 px row); a 133 px card shelf; 64 px result rows. */
  .page { height: 100%; overflow-y: auto; container: main / inline-size; }
  .tabs { position: sticky; top: 0; z-index: 3; padding: 16px var(--spacing); background: var(--panel); }
  .chipwrap { display: inline-flex; }
  .body { padding: 0 var(--spacing) 32px; transition: opacity 0.15s; }
  .body.stale { opacity: 0.6; }
  .top { margin-bottom: 16px; }
  .body :global(.carousel .track > .card) { flex-basis: 133.3px; }
  .body :global(.carousel) { margin-left: 0; }
  .body :global(section.flush) { margin-bottom: 0; padding-bottom: 22px; }
  .rows { margin-bottom: 24px; }
  .flush { margin: 0 calc(-1 * var(--spacing)); }
  .flush :global(.table) { padding-bottom: 0; }
  .center { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 4px; padding: 96px 24px; color: var(--text-2); }
  .center h2 { color: var(--text); margin: 16px 0 4px; font-size: 22px; line-height: 1.3; max-width: 520px; overflow-wrap: anywhere; }
  .center p { margin: 0; }
  .hint { color: var(--text-2); }
  .more { display: flex; justify-content: center; margin-top: 16px; }
  .more-btn { padding: 8px 20px; border-radius: 999px; border: 1px solid rgba(255, 255, 255, 0.4); font-weight: 700; }
  .more-btn:hover:not(:disabled) { border-color: var(--text); transform: scale(1.03); }
</style>
