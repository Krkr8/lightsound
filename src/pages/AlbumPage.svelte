<script lang="ts">
  import { untrack } from "svelte";
  import { Ellipsis } from "@lucide/svelte";
  import { catalogue } from "../lib/catalogue";
  import { api, type Album, type AlbumSummary, type Track } from "../lib/ipc";
  import { player } from "../lib/player.svelte";
  import { likes } from "../lib/likes.svelte";
  import { plays } from "../lib/plays.svelte";
  import { library } from "../lib/library.svelte";
  import { notify } from "../lib/notify.svelte";
  import { router } from "../lib/router.svelte";
  import { nextOffset } from "../lib/collections";
  import { run } from "../lib/actions";
  import { rememberName } from "../lib/nowFrom";
  import {
    albumKind, bestImage, copyrightLine, formatReleaseDate, formatTotalDuration, imageFor, releaseYear,
  } from "../lib/format";
  import EntityPage from "../components/EntityPage.svelte";
  import TrackTools from "../components/TrackTools.svelte";
  import SavedIcon from "../components/SavedIcon.svelte";
  import { menu } from "../lib/menu.svelte";
  import type { TrackView } from "../lib/trackSort";
  import TrackTable from "../components/TrackTable.svelte";
  import ArtistLinks from "../components/ArtistLinks.svelte";
  import Shelf from "../components/Shelf.svelte";
  import Card from "../components/Card.svelte";

  let { id }: { id: string } = $props();

  let album = $state.raw<Album | null>(null);
  // Raw: only ever replaced.
  let tracks = $state.raw<Track[]>([]);
  let next = $state<number | null>(null);
  let loadingMore = $state(false);
  let error = $state<string | null>(null);
  let more = $state.raw<AlbumSummary[]>([]);
  let generation = 0;

  // Re-run only when `id` changes; everything else is read untracked to avoid a reload loop.
  $effect(() => {
    const current = id;
    untrack(() => load(current));
  });

  function load(current: string) {
    const gen = ++generation;
    album = null;
    tracks = [];
    next = null;
    error = null;
    more = [];
    loadingMore = false;
    catalogue.album(current).then(
      (a) => {
        if (gen !== generation) return;
        album = a;
        tracks = a.tracks?.items ?? [];
        next = a.tracks ? nextOffset(a.tracks) : null;
        likes.ensure([a.uri]);
        rememberName(a.uri, a.name);
        const artistId = a.artists[0]?.id;
        if (artistId)
          catalogue.releases(artistId, "album,single").then(
            (p) => { if (gen === generation) more = p.items.filter((x) => x.id !== a.id); },
            () => {},
          );
      },
      (e) => { if (gen === generation) error = String(e).replace(/^Error: /, ""); },
    );
  }

  async function loadMore() {
    if (next === null || loadingMore || !album) return;
    const gen = generation;
    loadingMore = true;
    try {
      const page = await api.albumTracks(album.id, next);
      if (gen !== generation) return;
      tracks = [...tracks, ...page.items];
      next = nextOffset(page);
    } catch (e) {
      if (gen === generation) notify.error(e);
      next = null;
    } finally {
      if (gen === generation) loadingMore = false;
    }
  }

  let view = $state<TrackView>("list");

  $effect(() => {
    const uris = tracks.map((t) => t.uri);
    untrack(() => plays.ensure(uris));
  });
  const playsColumn = $derived(plays.column(tracks));

  function albumMenu(e: MouseEvent) {
    if (!album) return;
    const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const a = album;
    menu.open({ clientX: b.left, clientY: b.bottom }, [
      { label: saved ? "Remove from Your Library" : "Save to Your Library", action: toggleSaved },
      ...(a.artists[0]?.id ? [{ label: "Go to artist", action: () => router.go({ name: "artist", id: a.artists[0].id! }) }] : []),
    ], e.currentTarget as HTMLElement);
  }

  const saved = $derived(album ? likes.has(album.uri) : false);
  const allLoaded = $derived(!!album && next === null && tracks.length >= (album.tracks?.total ?? 0));
  const duration = $derived(tracks.reduce((sum, t) => sum + t.duration_ms, 0));
  const isLoadedHere = $derived(!!album && player.state.contextUri === album.uri);
  const isPlayingHere = $derived(player.state.playing && isLoadedHere);

  function playAll() {
    if (!album) return;
    run(isLoadedHere ? api.togglePlay() : api.playContext(album.uri));
  }

  async function toggleSaved() {
    if (!album) return;
    const { tracks: _t, copyrights: _c, ...summary } = album;
    try {
      const now = await likes.toggle(album.uri);
      library.albumSaved(summary, now);
      notify.show(now ? "Saved to Your Library" : "Removed from Your Library");
    } catch (e) {
      notify.error(e);
    }
  }
</script>

{#if error}
  <div class="msg">
    <h2>Couldn't open this album</h2>
    <p>{error}</p>
  </div>
{:else}
  <EntityPage
    kind={album ? albumKind(album) : ""}
    title={album?.name ?? ""}
    image={bestImage(album?.images)}
    playing={isPlayingHere}
    canPlay={!!album}
    shuffle={player.state.shuffle}
    onplay={playAll}
    onshuffle={() => run(api.setShuffle(!player.state.shuffle))}
    onnearend={loadMore}
  >
    {#snippet meta()}
      {#if album}
        <strong><ArtistLinks artists={album.artists} /></strong>
        {#if album.release_date}<span>• {releaseYear(album.release_date)}</span>{/if}
        <span>• {album.total_tracks} {album.total_tracks === 1 ? "song" : "songs"}{#if allLoaded}, {formatTotalDuration(duration)}{/if}</span>
      {/if}
    {/snippet}
    {#snippet actions()}
      {#if album}
        <button class="act" class:on={saved} aria-label={saved ? "Remove from Your Library" : "Save to Your Library"}
          title={saved ? "Remove from Your Library" : "Save to Your Library"} onclick={toggleSaved}>
          <SavedIcon {saved} size={32} />
        </button>
        <button class="act" aria-label="More options for {album.name}" onclick={albumMenu}><Ellipsis size={32} /></button>
      {/if}
    {/snippet}
    {#snippet tools()}<TrackTools bind:view sortable={false} />{/snippet}
    {#if album}
      <TrackTable {tracks} {view} regions showCover={false} showAlbum={false} extra={playsColumn} extraLabel="Plays"
        onplay={(t) => album && run(api.playContext(album.uri, t.uri))} ontoggle={() => run(api.togglePlay())} />
      {#if loadingMore}<p class="loading">Loading songs…</p>{/if}

      <footer>
        {#if album.release_date}<p class="date">{formatReleaseDate(album.release_date)}</p>{/if}
        {#each album.copyrights as c, i (i)}<p class="copy">{copyrightLine(c)}</p>{/each}
      </footer>

      {#if more.length && album.artists[0]}
        <div class="more">
          <Shelf title="More by {album.artists[0].name}"
            onshowall={() => album?.artists[0]?.id && router.go({ name: "artist", id: album.artists[0].id })}>
            {#each more as al (al.id)}
              <Card title={al.name} subtitle={`${releaseYear(al.release_date)} • ${albumKind(al)}`} image={imageFor(al.images, 200)}
                onclick={() => router.go({ name: "album", id: al.id })} onplay={() => run(api.playContext(al.uri))} />
            {/each}
          </Shelf>
        </div>
      {/if}
    {/if}
  </EntityPage>
{/if}

<style>
  .act { display: grid; place-items: center; color: var(--text-2); }
  .act:hover { color: var(--text); transform: scale(var(--hover-scale)); }
  .loading { margin: 0 var(--spacing); color: var(--text-2); font-size: var(--fs-sm); }
  footer { padding: 8px var(--spacing) 0; color: var(--text-2); }
  footer p { margin: 0; font-size: 11px; line-height: 1.6; }
  footer .date { font-size: var(--fs-sm); margin-bottom: 4px; }
  .more { padding: 32px var(--spacing); }
  .msg { padding: 64px 24px; }
  .msg p { color: var(--text-2); }
</style>
