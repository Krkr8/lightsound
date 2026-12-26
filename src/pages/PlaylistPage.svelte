<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { router } from "../lib/router.svelte";
  import { Ellipsis } from "@lucide/svelte";
  import { api, type Paging, type Playlist, type PlaylistTrack, type Track } from "../lib/ipc";
  import { DAY, isTemporary, saved } from "../lib/saved";
  import { isOwn, openEdit, openItemMenuAt, toggleSaved, type Item } from "../lib/itemMenu";
  import type { MenuItem } from "../lib/menu.svelte";
  import { notify } from "../lib/notify.svelte";
  import { PlaylistEdit } from "../lib/playlistEdit";
  import { noteRemoved, playlistKey, type KeptPlaylist } from "../lib/playlistSongs";
  import SavedIcon from "../components/SavedIcon.svelte";
  import { player } from "../lib/player.svelte";
  import { bestImage, formatTotalDuration, plainText } from "../lib/format";
  import { library } from "../lib/library.svelte";
  import { rememberName } from "../lib/nowFrom";
  import { run } from "../lib/actions";
  import { BACK_FRESH_MS, SongList, type SongListSnapshot } from "../lib/songList.svelte";
  import EntityPage from "../components/EntityPage.svelte";
  import ListStatus from "../components/ListStatus.svelte";
  import TrackTable from "../components/TrackTable.svelte";
  import TrackTools from "../components/TrackTools.svelte";
  import { filterTracks, sortTracks, type TrackSort } from "../lib/trackSort";
  import { ui } from "../lib/ui.svelte";

  /** The page mounts again for every visit, so `id` never changes. */
  let { id, onerror }: { id: string; onerror: (msg: string) => void } = $props();

  /** The list is kept as it was; `playlist.snapshot_id` tells next time whether it still is. */
  const KEEP_MS = 7 * DAY;
  /** What this visit had, for coming back to it. */
  interface Visit { playlist: Playlist; list: SongListSnapshot<PlaylistTrack>; sort: TrackSort; query: string }
  const entry = router.entry;
  const back = entry.kept.get("playlist") as Visit | undefined;

  let playlist = $state.raw<Playlist | null>(back?.playlist ?? null);
  let sort = $state<TrackSort>(back?.sort ?? "custom");
  let query = $state(back?.query ?? "");
  /** Why the song list can't be shown, if it can't. */
  let restricted = $state<string | null>(null);
  let error = $state<string | null>(null);
  /** The songs shown may not be those of the version in `playlist`: nothing is changed until they are. */
  let stale = $state(!back);
  let open = true;
  onDestroy(() => { open = false; });

  const NOT_LISTABLE =
    "Spotify doesn't let apps list the songs of this playlist. You can still play it with the button above.";
  const NEEDS_PLAYBACK = "Connect artist and playlist details in Settings to see this.";

  const list = new SongList<PlaylistTrack>(
    async (offset) => {
      try {
        const page = await api.playlistTracks(untrack(() => id), offset);
        // The backend falls back to the metadata service for followed playlists; an empty first page for a playlist
        // that has songs means neither route could list them.
        if (offset === 0 && page.items.length === 0 && knownTotal() > 0) restricted = NOT_LISTABLE;
        return page;
      } catch (e) {
        if (offset === 0 && !list.items.length && !isTemporary(e)) {
          restricted = String(e).includes("Playback is not connected") ? NEEDS_PLAYBACK : NOT_LISTABLE;
        }
        throw e;
      }
    },
    (page) => {
      if (page.offset === 0) {
        firstPage = page;
        stale = false;
      }
      keep();
    },
  );
  if (back) list.restore(back.list);
  $effect(() => {
    if (playlist && !restricted) entry.kept.set("playlist", { playlist, list: list.snapshot(), sort, query } satisfies Visit);
  });

  /** Song count from the library summary or the playlist itself; 0 if unknown. */
  const knownTotal = () => library.playlists.find((p) => p.id === id)?.items?.total ?? playlist?.items?.total ?? 0;

  /** The songs and the playlist's details arrive in either order. */
  let firstPage: Paging<PlaylistTrack> | null = null;
  function keep() {
    const page = list.whole() ?? firstPage;
    if (!playlist?.snapshot_id || !page?.items.length) return;
    void saved.put(playlistKey(id), { playlist, page } satisfies KeptPlaylist);
  }

  /** Searching and sorting need every song; otherwise pages load while scrolling. */
  const all = $derived(query.trim() !== "" || sort !== "custom");
  $effect(() => { if (all) untrack(load); });
  function load() {
    if (!restricted) void (all ? list.all(() => open && all && !restricted) : list.more());
  }

  onMount(async () => {
    if (back && Date.now() - back.list.at < BACK_FRESH_MS) return;
    const asked = api.playlist(id);
    asked.catch(() => {});
    let fresh = true;
    if (!back) {
      const old = await saved.get<KeptPlaylist>(playlistKey(id));
      if (!open) return;
      if (old) {
        fresh = Date.now() - old.at < KEEP_MS;
        playlist = old.value.playlist;
        list.show(old.value.page);
      }
    }
    const known = playlist;
    try {
      if (known) {
        // Later pages wait until it is known that what is shown still fits them.
        stale = true;
        const check = asked.then((p) => {
          if (fresh && p.snapshot_id && p.snapshot_id === known.snapshot_id) return void (stale = false);
          list.again();
          load();
        });
        list.hold(check);
      } else load();
      playlist = await asked;
      library.edits.delete(id);
      if (!known) keep();
    } catch (e) {
      if (known && isTemporary(e)) onerror(String(e));
      else error = String(e).replace(/^Error: /, "");
    }
  });
  $effect(() => { if (playlist) rememberName(playlist.uri, playlist.name); });

  const rows = $derived(filterTracks(sortTracks(list.items.map((track) => ({ track, added: track.added_at ?? undefined })), sort), query));
  const uris = $derived(rows.filter((r) => !r.track.is_local).map((r) => r.track.uri));
  const dated = $derived(list.items.some((t) => t.added_at));
  const duration = $derived(list.items.reduce((sum, t) => sum + t.duration_ms, 0));

  const own = $derived(!!playlist && isOwn(playlist));
  /** A new name shows at once. */
  const edited = $derived(library.edits.get(id) ?? playlist);
  const name = $derived(edited?.name ?? "");
  const item = $derived<Item | null>(playlist && { kind: "playlist", id, uri: playlist.uri, name, owner: playlist.owner });
  const description = $derived(plainText(edited?.description ?? ""));
  const inLibrary = $derived(library.playlists.some((p) => p.id === id));

  const changes = new PlaylistEdit({
    id: untrack(() => id),
    list,
    api,
    snapshot: () => playlist?.snapshot_id ?? null,
    changed(snapshot) {
      if (playlist) playlist = { ...playlist, snapshot_id: snapshot };
      firstPage = null;
      if (list.complete) keep();
      else if (all) load();
    },
    reload() {
      stale = true;
      list.again();
      load();
    },
  });
  /** Entries for songs of an own playlist. Spotify removes every copy of a song, so that is said before the click. */
  function songMenu(songs: Track[]): MenuItem[] {
    if (!own || stale) return [];
    const uris = [...new Set(songs.map((t) => t.uri))];
    const copies = list.items.filter((t) => uris.includes(t.uri)).length;
    const what = uris.length > 1 ? `Remove ${copies} songs from this playlist` : copies > 1 ? `Remove from this playlist (all ${copies} copies)` : "Remove from this playlist";
    return [{ label: what, action: () => remove(uris, copies) }];
  }
  async function remove(uris: string[], count: number) {
    try {
      await changes.remove(uris);
      noteRemoved(id, uris);
      notify.show(count === 1 ? `Removed from ${name}` : `Removed ${count} songs from ${name}`);
    } catch (e) {
      notify.error(e);
    }
  }
  const move = (from: number, to: number) => run(changes.move(from, to));

  const isLoadedHere = $derived(!!playlist && player.state.contextUri === playlist.uri);
  const isPlayingHere = $derived(player.state.playing && isLoadedHere);

  function play(t?: Track) {
    if (!playlist) return;
    // Untouched, Spotify plays the playlist itself; sorted or searched, what is shown here.
    if (!all) run(api.playContext(playlist.uri, t?.uri));
    else if (uris.length) run(api.playTracks(uris, t?.uri, playlist.uri));
  }
  function playAll() {
    if (isPlayingHere || (isLoadedHere && !query.trim())) run(api.togglePlay());
    else play();
  }
</script>

{#snippet status()}<ListStatus {list} {all} {query} found={rows.length} missing={list.complete ? (list.total ?? 0) - list.items.length : 0} onretry={load} />{/snippet}

{#if error}
  <div class="msg">
    <h2>Couldn't open this playlist</h2>
    <p>{error}</p>
  </div>
{:else}
  <EntityPage
    kind="Playlist"
    title={name}
    image={bestImage(playlist?.images)}
    playing={isPlayingHere}
    canPlay={!!playlist}
    shuffle={player.state.shuffle}
    onplay={playAll}
    onshuffle={() => run(api.setShuffle(!player.state.shuffle))}
    ontitle={own && item ? () => openEdit(item, description) : undefined}
    onnearend={() => { if (!restricted && !all && !list.error) list.more(); }}
  >
    {#snippet meta()}
      {#if description.trim()}<p class="desc">{description}</p>{/if}
      <strong>{playlist?.owner.display_name ?? playlist?.owner.id ?? ""}</strong>
      {#if list.total}<span>• {list.total} {list.total === 1 ? "song" : "songs"}{#if list.complete}, {formatTotalDuration(duration)}{/if}</span>{/if}
    {/snippet}
    {#snippet actions()}
      {#if item}
        {#if !own}
          <button class="act" aria-label={inLibrary ? "Remove from Your Library" : "Save to Your Library"}
            title={inLibrary ? "Remove from Your Library" : "Save to Your Library"} onclick={() => toggleSaved(item)}>
            <SavedIcon saved={inLibrary} size={32} />
          </button>
        {/if}
        <button class="act" aria-label="More options for {name}" onclick={(e) => openItemMenuAt(e.currentTarget, item)}><Ellipsis size={32} /></button>
      {/if}
    {/snippet}
    {#snippet tools()}{#if !restricted}<TrackTools bind:sort bind:query />{/if}{/snippet}
    {#if restricted}
      <p class="note">
        {#if restricted === NEEDS_PLAYBACK}
          Connect artist and playlist details in <button class="retry" onclick={() => router.go({ name: "settings" })}>Settings</button> to see this.
        {:else}{restricted}{/if}
      </p>
    {:else}
      {#if all && !list.complete}{@render status()}{/if}
      {#if rows.length}
        <TrackTable
          tracks={rows.map((r) => r.track)}
          addedAt={rows.map((r) => r.added ?? "")}
          showAdded={dated}
          view={ui.trackView}
          regions
          {songMenu}
          onmove={own && !all && !stale ? move : undefined}
          onplay={play}
          ontoggle={() => run(api.togglePlay())}
        />
      {/if}
      {#if !all || list.complete}{@render status()}{/if}
    {/if}
  </EntityPage>
{/if}

<style>
  .desc { margin: 0 0 4px; flex-basis: 100%; color: rgba(255, 255, 255, 0.7); font-size: var(--fs-sm); }
  .act { display: grid; place-items: center; color: var(--text-2); }
  .act:hover { color: var(--text); transform: scale(var(--hover-scale)); }
  .retry { text-decoration: underline; color: var(--text); }
  .note {
    margin: 0 var(--spacing); padding: 16px; max-width: 640px; border-radius: var(--radius); background: rgba(0, 0, 0, 0.25);
    color: var(--text-2); line-height: 1.5; font-size: var(--fs-sm);
  }
  .msg { padding: 64px 24px; }
  .msg p { color: var(--text-2); }
</style>
