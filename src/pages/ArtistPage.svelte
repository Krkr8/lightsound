<script lang="ts">
  import { untrack } from "svelte";
  import { Ellipsis } from "@lucide/svelte";
  import { catalogue } from "../lib/catalogue";
  import { api, type AlbumSummary, type Artist, type Paging, type Track } from "../lib/ipc";
  import { player } from "../lib/player.svelte";
  import { likes } from "../lib/likes.svelte";
  import { plays } from "../lib/plays.svelte";
  import { library } from "../lib/library.svelte";
  import { notify } from "../lib/notify.svelte";
  import { router } from "../lib/router.svelte";
  import { nextOffset } from "../lib/collections";
  import { run } from "../lib/actions";
  import { rememberName } from "../lib/nowFrom";
  import { albumKind, bestImage, formatCount, imageFor, releaseYear } from "../lib/format";
  import TrackTable from "../components/TrackTable.svelte";
  import Card from "../components/Card.svelte";
  import Chips from "../components/Chips.svelte";
  import Shelf from "../components/Shelf.svelte";
  import EntityPage from "../components/EntityPage.svelte";
  import { menu } from "../lib/menu.svelte";

  let { id }: { id: string } = $props();

  type Group = "album" | "single" | "compilation";
  const GROUPS: { value: Group; label: string }[] = [
    { value: "album", label: "Albums" },
    { value: "single", label: "Singles and EPs" },
    { value: "compilation", label: "Compilations" },
  ];
  const NOT_CONNECTED = "Playback is not connected yet.";

  let artist = $state<Artist | null>(null);
  /** Exact monthly listeners; null while loading or unknown (then it is left out). */
  let listeners = $state<number | null>(null);
  let error = $state<string | null>(null);
  let top = $state<Track[] | null>(null);
  /** null while loading; "offline" when playback isn't connected; other strings are errors. */
  let topProblem = $state<string | null>(null);
  /** What was picked here, for coming back to this visit. */
  interface Visit { showAllTop: boolean; group: Group }
  const entry = router.entry;
  const back = entry.kept.get("artist") as Visit | undefined;
  $effect(() => { entry.kept.set("artist", { showAllTop, group } satisfies Visit); });

  let showAllTop = $state(back?.showAllTop ?? false);
  let discography = $state<Record<Group, Paging<AlbumSummary> | null>>({ album: null, single: null, compilation: null });
  let group = $state<Group>(back?.group ?? "album");
  let loadingMore = $state(false);
  let generation = 0;

  // Re-run only when `id` changes; everything else is read untracked to avoid a reload loop.
  $effect(() => {
    const current = id;
    untrack(() => load(current));
  });

  function load(current: string) {
    const gen = ++generation;
    const mine = () => gen === generation;
    artist = null;
    listeners = null;
    error = null;
    top = null;
    topProblem = null;
    discography = { album: null, single: null, compilation: null };
    loadingMore = false;
    catalogue.artist(current).then(
      (a) => { if (mine()) { artist = a; likes.ensure([a.uri]); rememberName(a.uri, a.name); } },
      (e) => { if (mine()) error = String(e).replace(/^Error: /, ""); },
    );
    catalogue.listeners(current).then((n) => { if (mine()) listeners = n; }, () => {});
    loadTop(current, gen);
    for (const g of GROUPS) {
      catalogue.releases(current, g.value).then(
        (p) => {
          if (!mine()) return;
          discography = { ...discography, [g.value]: p };
          settleGroup();
        },
        () => {
          if (!mine()) return;
          discography = { ...discography, [g.value]: { items: [], total: 0, offset: 0, limit: 20, next: null } };
          settleGroup();
        },
      );
    }
  }

  function loadTop(current: string, gen: number) {
    top = null;
    topProblem = null;
    // Popular songs come from the metadata service, which needs the optional details sign-in; that case is not an error.
    catalogue.topTracks(current).then(
      (t) => { if (gen === generation) top = t; },
      (e) => { if (gen === generation) topProblem = String(e).includes(NOT_CONNECTED) ? "offline" : String(e).replace(/^Error: /, ""); },
    );
  }

  /** If the selected chip turned out empty (e.g. an artist with only singles), select the first one with releases. */
  function settleGroup() {
    const current = discography[group];
    if (!current || current.items.length > 0) return;
    const first = GROUPS.find((g) => (discography[g.value]?.items.length ?? 0) > 0);
    if (first) group = first.value;
  }

  async function loadMoreReleases() {
    const page = discography[group];
    const offset = page ? nextOffset(page) : null;
    if (offset === null || loadingMore) return;
    const gen = generation;
    const g = group;
    loadingMore = true;
    try {
      const more = await api.artistAlbums(id, g, offset);
      if (gen !== generation) return;
      const current = discography[g];
      discography = { ...discography, [g]: { ...more, items: [...(current?.items ?? []), ...more.items] } };
    } catch (e) {
      notify.error(e);
    } finally {
      if (gen === generation) loadingMore = false;
    }
  }

  $effect(() => {
    const uris = (top ?? []).map((t) => t.uri);
    untrack(() => plays.ensure(uris));
  });
  const playsColumn = $derived(plays.column(top ?? []));

  const following = $derived(artist ? likes.has(artist.uri) : false);
  const shownTop = $derived((top ?? []).slice(0, showAllTop ? 10 : 5));
  const topUris = $derived((top ?? []).map((t) => t.uri));
  const isLoadedHere = $derived(!!artist && player.state.contextUri === artist.uri);
  const isPlayingHere = $derived(player.state.playing && isLoadedHere);
  const groups = $derived(GROUPS.filter((g) => (discography[g.value]?.items.length ?? 0) > 0));
  const discLoaded = $derived(GROUPS.every((g) => discography[g.value] !== null));
  const releases = $derived(discography[group]?.items ?? []);
  const hasMoreReleases = $derived(!!discography[group] && nextOffset(discography[group]!) !== null);
  const genres = $derived(artist?.genres.slice(0, 3).join(", ") ?? "");

  function playArtist() {
    if (!artist) return;
    run(isLoadedHere ? api.togglePlay() : api.playContext(artist.uri));
  }

  function artistMenu(e: MouseEvent) {
    if (!artist) return;
    const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu.open({ clientX: b.left, clientY: b.bottom }, [
      { label: following ? "Unfollow" : "Follow", action: toggleFollow },
    ], e.currentTarget as HTMLElement);
  }

  async function toggleFollow() {
    if (!artist) return;
    try {
      const now = await likes.toggle(artist.uri);
      library.artistFollowed(artist, now);
    } catch (e) {
      notify.error(e);
    }
  }
</script>

{#if error}
  <div class="msg">
    <h2>Couldn't open this artist</h2>
    <p>{error}</p>
  </div>
{:else}
  <EntityPage
    flat
    kind=""
    title={artist?.name ?? ""}
    image={bestImage(artist?.images)}
    round
    titleKind="artist"
    metaRegion=""
    playing={isPlayingHere}
    canPlay={!!artist}
    shuffle={player.state.shuffle}
    onplay={playArtist}
    onshuffle={() => run(api.setShuffle(!player.state.shuffle))}
  >
    {#snippet meta()}
      {#if listeners !== null}<span class="genres" data-region="artist-listeners:text">{formatCount(listeners)} monthly listeners</span>{/if}
      {#if genres}<span class="genres">{listeners !== null ? "• " : ""}{genres}</span>{/if}
    {/snippet}
    {#snippet actions()}
      {#if artist}
        <button class="follow" aria-pressed={following} data-region="artist-follow" onclick={toggleFollow}>{following ? "Following" : "Follow"}</button>
        <button class="more-act" aria-label="More options for {artist.name}" onclick={artistMenu}><Ellipsis size={32} /></button>
      {/if}
    {/snippet}

    <div class="sections">
      {#if !(top && top.length === 0)}
        <section>
          <h2 data-region="artist-section-title:text">Popular</h2>
          {#if topProblem === "offline"}
            <p class="note">Connect artist and playlist details in <button class="retry" onclick={() => router.go({ name: "settings" })}>Settings</button> to see this.</p>
          {:else if topProblem}
            <p class="note">Couldn't load popular songs. <button class="retry" onclick={() => loadTop(id, generation)}>Try again</button></p>
          {:else if top === null}
            <p class="note">Loading popular songs…</p>
          {:else}
            <div class="flush">
              <TrackTable tracks={shownTop} showHeader={false} showAlbum={false} showArtists={false} extra={playsColumn} regions
                onplay={(t) => run(api.playTracks(topUris, t.uri, artist?.uri))} ontoggle={() => run(api.togglePlay())} />
            </div>
            {#if top.length > 5}
              <button class="see-more" onclick={() => (showAllTop = !showAllTop)}>{showAllTop ? "Show less" : "See more"}</button>
            {/if}
          {/if}
        </section>
      {/if}

      {#if !discLoaded && groups.length === 0}
        <p class="note">Loading releases…</p>
      {:else if groups.length > 0}
        <Shelf title="Discography" region="artist-shelf">
          {#snippet top()}<Chips label="Release type" options={groups} value={group} onchange={(v) => v && (group = v)} />{/snippet}
          {#each releases as al, i (al.id)}
            <Card title={al.name} subtitle={`${releaseYear(al.release_date)} • ${albumKind(al)}`} image={imageFor(al.images, 200)}
              region={i === 0 ? "artist-card" : undefined}
              onclick={() => router.go({ name: "album", id: al.id })} onplay={() => run(api.playContext(al.uri))} />
          {/each}
        </Shelf>
        {#if hasMoreReleases}
          <div class="more"><button class="more-btn" disabled={loadingMore} onclick={loadMoreReleases}>{loadingMore ? "Loading…" : "Show more"}</button></div>
        {/if}
      {/if}
    </div>
  </EntityPage>
{/if}

<style>
  .genres { font-size: var(--fs-md) !important; line-height: 32px !important; color: var(--text); }
  .follow {
    height: 32px; padding: 4px 16px; border-radius: var(--radius-pill); border: 1px solid rgba(255, 255, 255, 0.5);
    font-size: var(--fs-sm); line-height: var(--lh-sm); font-weight: var(--fw-bold); color: var(--text);
  }
  .follow:hover { border-color: var(--text); transform: scale(var(--hover-scale)); }
  .more-act { display: grid; place-items: center; color: var(--text-2); }
  .more-act:hover { color: var(--text); transform: scale(var(--hover-scale)); }
  .sections { padding: 0 var(--spacing); }
  section { margin-bottom: 32px; }
  h2 { margin: 8px 0 16px; font-size: var(--fs-xl); line-height: var(--lh-xl); font-weight: var(--fw-bold); }
  .flush { margin: 0 calc(-1 * var(--spacing)); }
  .flush :global(.table) { padding-bottom: 0; }
  .see-more { margin: 16px 0 0 16px; font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--text-2); }
  .see-more:hover { color: var(--text); }
  .note { margin: 0 0 24px; padding: 16px; max-width: 640px; border-radius: var(--radius); background: rgba(0, 0, 0, 0.25); color: var(--text-2); line-height: 1.5; font-size: var(--fs-sm); }
  .retry { text-decoration: underline; color: var(--text); }
  .more { display: flex; justify-content: center; margin: -24px 0 32px; }
  .more-btn { padding: 8px 20px; border-radius: 999px; border: 1px solid rgba(255, 255, 255, 0.4); font-weight: 700; font-size: var(--fs-sm); }
  .more-btn:hover:not(:disabled) { border-color: var(--text); transform: scale(1.03); }
  .msg { padding: 64px 24px; }
  .msg p { color: var(--text-2); }
</style>
