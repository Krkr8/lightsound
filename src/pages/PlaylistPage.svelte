<script lang="ts">
  import { router } from "../lib/router.svelte";
  import { untrack } from "svelte";
  import { api, type Paging, type Playlist, type PlaylistTrack } from "../lib/ipc";
  import { DAY, isOffline, saved } from "../lib/saved";
  import { player } from "../lib/player.svelte";
  import { bestImage } from "../lib/format";
  import { library } from "../lib/library.svelte";
  import EntityPage from "../components/EntityPage.svelte";
  import TrackTable from "../components/TrackTable.svelte";
  import TrackTools from "../components/TrackTools.svelte";
  import { filterTracks, sortTracks, type TrackSort, type TrackView } from "../lib/trackSort";
  import { formatTotalDuration } from "../lib/format";

  let { id, onerror }: { id: string; onerror: (msg: string) => void } = $props();

  let playlist = $state.raw<Playlist | null>(null);
  // Raw: the list is only ever replaced, and deep tracking of every song is slow on long lists.
  let tracks = $state.raw<PlaylistTrack[]>([]);
  let total = $state(0);
  let nextOffset = $state<number | null>(0);
  let loadingMore = $state(false);
  /** Why the song list can't be shown, if it can't. */
  let restricted = $state<string | null>(null);
  let error = $state<string | null>(null);
  /** Bumped on every reset so responses for an earlier visit (even of the same id) are dropped. */
  let generation = 0;

  /** The first page as it was last time; `playlist.snapshot_id` tells whether it still is. */
  interface KeptPlaylist { playlist: Playlist; page: Paging<PlaylistTrack> }
  const KEEP_MS = 7 * DAY;

  function show(page: Paging<PlaylistTrack>) {
    tracks = page.offset === 0 ? page.items : [...tracks, ...page.items];
    total = page.total;
    nextOffset = page.next ? page.offset + page.limit : null;
  }

  async function loadMore(forId: string) {
    if (nextOffset === null || loadingMore) return;
    const gen = generation;
    loadingMore = true;
    try {
      const first = nextOffset === 0;
      const page = await api.playlistTracks(forId, nextOffset);
      if (gen !== generation) return;
      show(page);
      if (first) firstPage = page;
      keep(forId);
      // The backend falls back to the metadata service for followed playlists; an empty first page for a playlist
      // that has songs means neither route could list them.
      if (first && page.items.length === 0 && knownTotal(forId) > 0) restricted = NOT_LISTABLE;
    } catch (e) {
      if (gen !== generation) return;
      if (tracks.length === 0) {
        restricted = String(e).includes("Playback is not connected") ? NEEDS_PLAYBACK : NOT_LISTABLE;
      } else onerror(String(e));
      nextOffset = null;
    } finally {
      if (gen === generation) loadingMore = false;
    }
  }

  const NOT_LISTABLE =
    "Spotify doesn't let apps list the songs of this playlist. You can still play it with the button above.";
  const NEEDS_PLAYBACK = "Connect artist and playlist details in Settings to see this.";

  /** Song count from the library summary or the playlist itself; 0 if unknown. */
  function knownTotal(forId: string): number {
    return library.playlists.find((p) => p.id === forId)?.items?.total ?? (playlist?.id === forId ? playlist.items?.total : 0) ?? 0;
  }

  // Re-run only when `id` changes; everything else is read untracked to avoid a reload loop.
  $effect(() => {
    const current = id;
    untrack(() => reset(current));
  });

  /** The page and the playlist's details arrive in either order. */
  let firstPage: Paging<PlaylistTrack> | null = null;
  function keep(forId: string) {
    if (!playlist?.snapshot_id || playlist.id !== forId || !firstPage?.items.length) return;
    void saved.put(`playlist ${forId}`, { playlist, page: firstPage } satisfies KeptPlaylist);
    firstPage = null;
  }

  async function reset(current: string) {
    const gen = ++generation;
    loadingMore = false;
    playlist = null;
    tracks = [];
    total = 0;
    nextOffset = 0;
    restricted = null;
    error = null;
    firstPage = null;
    const asked = api.playlist(current);
    asked.catch(() => {});
    const old = await saved.get<KeptPlaylist>(`playlist ${current}`);
    if (gen !== generation) return;
    const known = old && Date.now() - old.at < KEEP_MS ? old.value : null;
    if (known) {
      playlist = known.playlist;
      show(known.page);
      // Later pages wait until it is known that this one still fits them.
      loadingMore = true;
    } else loadMore(current);
    try {
      const p = await asked;
      if (gen !== generation) return;
      playlist = p;
      if (!known) return keep(current);
      loadingMore = false;
      if (p.snapshot_id && p.snapshot_id === known.playlist.snapshot_id) return;
      nextOffset = 0;
      await loadMore(current);
    } catch (e) {
      if (gen !== generation) return;
      if (known && isOffline(e)) onerror(String(e));
      else error = String(e);
      if (known) loadingMore = false;
    }
  }

  const isThisContextPlaying = $derived(
    player.state.playing && tracks.some((t) => t.uri === player.state.trackUri),
  );

  function playAll() {
    if (!playlist) return;
    if (isThisContextPlaying) api.togglePlay().catch((e) => onerror(String(e)));
    else api.playContext(playlist.uri).catch((e) => onerror(String(e)));
  }

  let sort = $state<TrackSort>("custom");
  let view = $state<TrackView>("list");
  let query = $state("");
  const rows = $derived(filterTracks(sortTracks(tracks.map((track) => ({ track, added: track.added_at ?? undefined })), sort), query));
  const dated = $derived(tracks.some((t) => t.added_at));
  const duration = $derived(tracks.reduce((sum, t) => sum + t.duration_ms, 0));
</script>

{#if error}
  <div class="msg">
    <h2>Couldn't open this playlist</h2>
    <p>{error}</p>
  </div>
{:else}
  <EntityPage
    kind="Playlist"
    title={playlist?.name ?? ""}
    image={bestImage(playlist?.images)}
    playing={isThisContextPlaying}
    canPlay={!!playlist}
    shuffle={player.state.shuffle}
    onplay={playAll}
    onshuffle={() => api.setShuffle(!player.state.shuffle).catch((e) => onerror(String(e)))}
    onnearend={() => { if (!restricted) loadMore(id); }}
  >
    {#snippet meta()}
      {#if playlist?.description}<p class="desc">{playlist.description.replace(/<[^>]+>/g, "")}</p>{/if}
      <strong>{playlist?.owner.display_name ?? playlist?.owner.id ?? ""}</strong>
      {#if total > 0}<span>• {total} {total === 1 ? "song" : "songs"}{#if nextOffset === null}, {formatTotalDuration(duration)}{/if}</span>{/if}
    {/snippet}
    {#snippet tools()}{#if !restricted}<TrackTools bind:sort bind:view bind:query />{/if}{/snippet}
    {#if restricted}
      <p class="note">
        {#if restricted === NEEDS_PLAYBACK}
          Connect artist and playlist details in <button class="retry" onclick={() => router.go({ name: "settings" })}>Settings</button> to see this.
        {:else}{restricted}{/if}
      </p>
    {:else}
      <TrackTable
        tracks={rows.map((r) => r.track)}
        addedAt={rows.map((r) => r.added ?? "")}
        showAdded={dated}
        {view}
        regions
        onplay={(t) => playlist && api.playContext(playlist.uri, t.uri).catch((e) => onerror(String(e)))}
        ontoggle={() => api.togglePlay().catch((e) => onerror(String(e)))}
      />
      {#if loadingMore}<p class="loading">Loading songs…</p>{/if}
    {/if}
  </EntityPage>
{/if}

<style>
  .desc { margin: 0 0 4px; flex-basis: 100%; color: rgba(255, 255, 255, 0.7); font-size: var(--fs-sm); }
  .note, .loading { margin: 0 var(--spacing); color: var(--text-2); line-height: 1.5; font-size: var(--fs-sm); }
  .retry { text-decoration: underline; color: var(--text); }
  .note { padding: 16px; background: rgba(0, 0, 0, 0.25); border-radius: var(--radius); max-width: 640px; }
  .msg { padding: 64px 24px; }
  .msg p { color: var(--text-2); }
</style>
