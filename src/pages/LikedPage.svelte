<script lang="ts">
  import { onMount, tick } from "svelte";
  import { api, type SavedTrack, type Track } from "../lib/ipc";
  import { player } from "../lib/player.svelte";
  import { likes } from "../lib/likes.svelte";
  import { library } from "../lib/library.svelte";
  import { nearBottom, nextOffset } from "../lib/collections";
  import { run } from "../lib/actions";
  import EntityPage from "../components/EntityPage.svelte";
  import TrackTools from "../components/TrackTools.svelte";
  import Cover from "../components/Cover.svelte";
  import { filterTracks, sortTracks, type TrackSort, type TrackView } from "../lib/trackSort";
  import { imageFor } from "../lib/format";
  import LikedArt from "../components/LikedArt.svelte";
  import TrackTable from "../components/TrackTable.svelte";

  // Raw: the list is only ever replaced, and deep tracking of every song is slow on long lists.
  let saved = $state.raw<SavedTrack[]>([]);
  let total = $state<number | null>(null);
  let next = $state<number | null>(0);
  let loading = $state(false);
  let error = $state<string | null>(null);
  let scroller = $state<HTMLDivElement | null>(null);

  /** Loads the next page of 50. Never fetches the whole list up front. */
  async function loadMore() {
    if (next === null || loading) return;
    loading = true;
    try {
      const page = await api.savedTracks(next);
      likes.mark(page.items.map((s) => s.track.uri), true);
      saved = [...saved, ...page.items];
      total = page.total;
      next = nextOffset(page);
      error = null;
    } catch (e) {
      error = String(e).replace(/^Error: /, "");
    } finally {
      loading = false;
    }
    // Scroll events that arrived while loading were ignored, and a tall window may not scroll at all:
    // if the user is (still) near the end, fetch the next page now.
    await tick();
    if (scroller && next !== null && !error && nearBottom(scroller)) loadMore();
  }

  onMount(() => {
    loadMore();
  });

  // Songs unliked on this page drop out of the list.
  const visible = $derived(saved.filter((s) => !likes.known(s.track.uri) || likes.has(s.track.uri)));
  const tracks = $derived(visible.map((s) => s.track));
  const addedAt = $derived(visible.map((s) => s.added_at));
  const removed = $derived(saved.length - visible.length);
  const count = $derived(total === null ? null : Math.max(0, total - removed));
  const uris = $derived(tracks.filter((t) => !t.is_local).map((t) => t.uri));

  const isPlayingHere = $derived(player.state.playing && uris.includes(player.state.trackUri ?? ""));

  function play(t?: Track) {
    if (!uris.length) return;
    run(api.playTracks(uris, t?.uri));
  }
  function playAll() {
    if (isPlayingHere) run(api.togglePlay());
    else play();
  }

  let sort = $state<TrackSort>("added");
  let view = $state<TrackView>("list");
  let query = $state("");
  const rows = $derived(filterTracks(sortTracks(visible.map((s) => ({ track: s.track, added: s.added_at })), sort), query));
  const avatar = $derived(imageFor(library.me?.images, 24));
</script>

<EntityPage
  kind="Playlist"
  title="Liked Songs"
  color="color-mix(in srgb, var(--accent) 62%, #000)"
  playing={isPlayingHere}
  canPlay={uris.length > 0}
  shuffle={player.state.shuffle}
  onplay={playAll}
  onshuffle={() => run(api.setShuffle(!player.state.shuffle))}
  onnearend={loadMore}
  bind:scroller
>
  {#snippet art(size)}<LikedArt {size} radius={4} />{/snippet}
  {#snippet meta()}
    {#if avatar}<Cover src={avatar} size={24} radius={12} />{/if}
    <strong>{library.me?.display_name ?? "You"}</strong>
    {#if count !== null}<span>• {count} {count === 1 ? "song" : "songs"}</span>{/if}
  {/snippet}
  {#snippet tools()}<TrackTools bind:sort bind:view bind:query searchLabel="Search in Liked Songs" />{/snippet}
  {#if rows.length}
    <TrackTable tracks={rows.map((r) => r.track)} addedAt={rows.map((r) => r.added ?? "")} showAdded {view} regions
      onplay={(t) => play(t)} ontoggle={() => run(api.togglePlay())} />
  {/if}
  {#if loading}
    <p class="note">Loading songs…</p>
  {:else if error}
    <p class="note">Couldn't load your liked songs. {error} <button class="retry" onclick={loadMore}>Try again</button></p>
  {:else if count === 0}
    <div class="empty">
      <h2>Songs you like will appear here</h2>
      <p>Save songs with the + button.</p>
    </div>
  {/if}
</EntityPage>

<style>
  .note { margin: 0 var(--spacing) 24px; color: var(--text-2); font-size: var(--fs-sm); }
  .retry { text-decoration: underline; color: var(--text); }
  .empty { padding: 32px 24px; text-align: center; }
  .empty h2 { margin: 0 0 8px; font-size: var(--fs-xl); }
  .empty p { margin: 0; color: var(--text-2); }
</style>
