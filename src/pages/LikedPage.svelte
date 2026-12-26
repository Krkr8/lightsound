<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from "svelte";
  import { LIKED } from "../../core/models";
  import { api, type Paging, type SavedTrack, type Track } from "../lib/ipc";
  import { DAY, listMark, saved as store } from "../lib/saved";
  import { player } from "../lib/player.svelte";
  import { likes } from "../lib/likes.svelte";
  import { library } from "../lib/library.svelte";
  import { nearBottom } from "../lib/collections";
  import { run } from "../lib/actions";
  import { router } from "../lib/router.svelte";
  import { BACK_FRESH_MS, SongList, joinFront, type SongListSnapshot } from "../lib/songList.svelte";
  import EntityPage from "../components/EntityPage.svelte";
  import ListStatus from "../components/ListStatus.svelte";
  import TrackTools from "../components/TrackTools.svelte";
  import Cover from "../components/Cover.svelte";
  import { filterTracks, sortTracks, type TrackSort, type TrackView } from "../lib/trackSort";
  import { imageFor } from "../lib/format";
  import LikedArt from "../components/LikedArt.svelte";
  import TrackTable from "../components/TrackTable.svelte";

  /** The list as it was last time, shown at once; `mark` tells whether it still is. */
  interface KeptLiked { mark: string; page: Paging<SavedTrack> }
  const KEEP_MS = 7 * DAY;
  const era = store.begin();
  /** What this visit had, for coming back to it. */
  interface Visit { list: SongListSnapshot<SavedTrack>; mark: string; total: number | null; sort: TrackSort; view: TrackView; query: string }
  const entry = router.entry;
  const back = entry.kept.get("liked") as Visit | undefined;

  let sort = $state<TrackSort>(back?.sort ?? "added");
  let view = $state<TrackView>(back?.view ?? "list");
  let query = $state(back?.query ?? "");
  let scroller = $state<HTMLDivElement | null>(null);
  let mark = $state.raw(back?.mark ?? "");
  let firstPage: Paging<SavedTrack> | null = null;
  /** The whole list from before a change, to add what is new to. */
  let before: SavedTrack[] = [];
  let open = true;
  onDestroy(() => { open = false; });

  const uriOf = (s: SavedTrack) => s.track.uri;
  function heart(page: Paging<SavedTrack>, old = false) {
    if (page.offset === 0) {
      const now = new Set(page.items.map(uriOf));
      likes.forget(list.items.map(uriOf).filter((u) => !now.has(u)));
    }
    // An old page doesn't know what was removed here since.
    likes.mark(page.items.map(uriOf).filter((u) => !old || !likes.known(u)), true);
  }

  const list = new SongList<SavedTrack>(
    async (offset) => {
      let page = await api.savedTracks(offset);
      if (offset === 0) {
        const newest = page.items[0];
        mark = listMark(page.total, newest && { added_at: newest.added_at, uri: newest.track.uri });
        page = joinFront(page, before, (s) => `${s.added_at} ${uriOf(s)}`);
      }
      heart(page);
      return page;
    },
    (page) => {
      if (page.offset === 0) firstPage = page;
      const keep = list.whole() ?? (page.offset === 0 ? firstPage : null);
      if (keep) void store.put("liked", { mark, page: keep } satisfies KeptLiked, era);
    },
  );
  if (back) list.restore(back.list);
  $effect(() => {
    entry.kept.set("liked", { list: list.snapshot(), mark, total: library.likedTotal, sort, view, query } satisfies Visit);
  });

  /** Searching and most sort orders need every song; otherwise pages load while scrolling. */
  const all = $derived(query.trim() !== "" || (sort !== "added" && sort !== "custom"));
  $effect(() => { if (all) untrack(load); });
  function load() {
    void (all ? list.all(() => open && all) : more());
  }
  async function more() {
    if (list.loading || !(await list.more())) return;
    // Scroll events that arrived while loading were ignored, and a tall window may not scroll at all:
    // if the user is (still) near the end, fetch the next page now.
    await tick();
    if (open && scroller && !list.complete && nearBottom(scroller)) more();
  }

  onMount(async () => {
    if (back && Date.now() - back.list.at < BACK_FRESH_MS && back.total === library.likedTotal) return;
    if (!back) {
      const old = await store.get<KeptLiked>("liked");
      if (!open) return;
      if (!old || Date.now() - old.at >= KEEP_MS) return load();
      heart(old.value.page, true);
      list.show(old.value.page);
      mark = old.value.mark;
    }
    // Later pages wait until it is known that what is shown still fits them.
    const known = mark;
    const check = library.likedMark().then((now) => {
      if (now === known) return;
      before = list.complete ? list.items : [];
      list.again();
      load();
    });
    list.hold(check);
  });

  // Songs unliked on this page drop out of the list.
  const visible = $derived(list.items.filter((s) => !likes.known(uriOf(s)) || likes.has(uriOf(s))));
  const removed = $derived(list.items.length - visible.length);
  const count = $derived(list.total === null ? null : Math.max(0, list.total - removed));
  const rows = $derived(filterTracks(sortTracks(visible.map((s) => ({ track: s.track, added: s.added_at })), sort), query));
  const uris = $derived(rows.filter((r) => !r.track.is_local).map((r) => r.track.uri));

  const isLoadedHere = $derived(player.state.contextUri === LIKED);
  const isPlayingHere = $derived(player.state.playing && isLoadedHere);

  function play(t?: Track) {
    if (!uris.length) return;
    // Untouched, Spotify plays the whole collection; sorted or searched, what is shown here.
    run(all ? api.playTracks(uris, t?.uri, LIKED) : api.playLiked(library.me?.id, uris, t?.uri));
  }
  function playAll() {
    if (isPlayingHere || (isLoadedHere && !query.trim())) run(api.togglePlay());
    else play();
  }

  const avatar = $derived(imageFor(library.me?.images, 24));
</script>

{#snippet status()}<ListStatus {list} {all} {query} found={rows.length} onretry={load} />{/snippet}

<EntityPage
  kind="Playlist"
  title="Liked Songs"
  color="color-mix(in srgb, var(--accent) 62%, #000)"
  playing={isPlayingHere}
  canPlay={uris.length > 0}
  shuffle={player.state.shuffle}
  onplay={playAll}
  onshuffle={() => run(api.setShuffle(!player.state.shuffle))}
  onnearend={() => { if (!all && !list.error) more(); }}
  bind:scroller
>
  {#snippet art(size)}<LikedArt {size} radius={4} />{/snippet}
  {#snippet meta()}
    {#if avatar}<Cover src={avatar} size={24} radius={12} />{/if}
    <strong>{library.me?.display_name ?? "You"}</strong>
    {#if count !== null}<span>• {count} {count === 1 ? "song" : "songs"}</span>{/if}
  {/snippet}
  {#snippet tools()}<TrackTools bind:sort bind:view bind:query searchLabel="Search in Liked Songs" />{/snippet}
  {#if all && !list.complete}{@render status()}{/if}
  {#if rows.length}
    <TrackTable tracks={rows.map((r) => r.track)} addedAt={rows.map((r) => r.added ?? "")} showAdded {view} regions
      onplay={(t) => play(t)} ontoggle={() => run(api.togglePlay())} />
  {/if}
  {#if !all || list.complete}{@render status()}{/if}
  {#if count === 0 && !list.error && !list.loading}
    <div class="empty">
      <h2>Songs you like will appear here</h2>
      <p>Save songs with the + button.</p>
    </div>
  {/if}
</EntityPage>

<style>
  .empty { padding: 32px 24px; text-align: center; }
  .empty h2 { margin: 0 0 8px; font-size: var(--fs-xl); }
  .empty p { margin: 0; color: var(--text-2); }
</style>
