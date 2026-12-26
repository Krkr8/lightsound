<script lang="ts">
  import { onMount } from "svelte";
  import { Play } from "@lucide/svelte";
  import { api } from "../lib/ipc";
  import { library } from "../lib/library.svelte";
  import { router } from "../lib/router.svelte";
  import { home } from "../lib/home.svelte";
  import { recentAlbums } from "../lib/collections";
  import { imageFor, joinArtists } from "../lib/format";
  import { openSongMenu, playInAlbum, run } from "../lib/actions";
  import { albumItem, artistItem, playlistItem } from "../lib/itemMenu";
  import { overlayScroll } from "../lib/scrollbar";
  import Cover from "../components/Cover.svelte";
  import Card from "../components/Card.svelte";
  import Shelf from "../components/Shelf.svelte";
  import LikedArt from "../components/LikedArt.svelte";
  import { keepScroll } from "../lib/keepScroll";

  const entry = router.entry;
  onMount(() => home.load());

  const recent = $derived(recentAlbums(home.history));
  /** Eight shortcut tiles: Liked Songs, then playlists. */
  const quick = $derived(library.playlists.slice(0, 7));
  const nothingYet = $derived(
    !library.loading && !library.playlists.length && !recent.length && !home.topArtists.length && !home.topTracks.length,
  );
</script>

<div class="page" use:overlayScroll use:keepScroll={entry}>
  {#if quick.length || library.likedTotal}
    <section class="quick" aria-label="Shortcuts" data-region="home-shortcuts">
      <div class="tile">
        <button class="tile-main" data-region="home-shortcut" onclick={() => router.go({ name: "liked" })}>
          <span data-region="home-shortcut-image"><LikedArt size={48} radius={0} /></span>
          <span class="name" data-region="home-shortcut-title:text">Liked Songs</span>
        </button>
      </div>
      {#each quick as pl (pl.id)}
        <div class="tile">
          <button class="tile-main" onclick={() => router.go({ name: "playlist", id: pl.id })}>
            <Cover src={imageFor(pl.images, 64)} size={48} radius={0} />
            <span class="name">{pl.name}</span>
          </button>
          <button class="tile-play" aria-label="Play {pl.name}" onclick={() => run(api.playContext(pl.uri))}>
            <Play size={16} fill="currentColor" />
          </button>
        </div>
      {/each}
    </section>
  {/if}

  {#if recent.length}
    <Shelf title="Recently played" carousel flush region="shelf" onshowall={() => router.go({ name: "section", id: "recent" })}>
      {#each recent as al, i (al.uri)}
        <Card title={al.name} subtitle="Album" image={imageFor(al.images, 200)} region={i === 0 ? "card" : undefined}
          onclick={() => router.go({ name: "album", id: al.id })} onplay={() => run(api.playContext(al.uri))}
          item={albumItem(al)} />
      {/each}
    </Shelf>
  {/if}

  {#if home.topArtists.length}
    <Shelf title="Your top artists" carousel flush onshowall={() => router.go({ name: "section", id: "artists" })}>
      {#each home.topArtists as a (a.id)}
        <Card title={a.name} subtitle="Artist" image={imageFor(a.images, 200)} round
          onclick={() => router.go({ name: "artist", id: a.id })} onplay={() => run(api.playContext(a.uri))}
          item={artistItem(a)} />
      {/each}
    </Shelf>
  {/if}

  {#if home.topTracks.length}
    <Shelf title="Your top songs" carousel flush onshowall={() => router.go({ name: "section", id: "tracks" })}>
      {#each home.topTracks as t (t.uri)}
        <Card title={t.name} subtitle={joinArtists(t.artists)} image={imageFor(t.album?.images, 200)}
          onclick={() => t.album?.id ? router.go({ name: "album", id: t.album.id }) : playInAlbum(t)} onplay={() => playInAlbum(t)}
          oncontextmenu={(e) => openSongMenu(e, t)} />
      {/each}
    </Shelf>
  {/if}

  {#if library.playlists.length}
    <Shelf title="Your playlists" carousel flush onshowall={() => router.go({ name: "library" })}>
      {#each library.playlists as pl (pl.id)}
        <Card title={pl.name} subtitle={`By ${pl.owner.display_name ?? pl.owner.id}`} image={imageFor(pl.images, 200)}
          onclick={() => router.go({ name: "playlist", id: pl.id })} onplay={() => run(api.playContext(pl.uri))}
          item={playlistItem(pl)} />
      {/each}
    </Shelf>
  {/if}

  {#if nothingYet}
    <p class="empty">Play some music in any Spotify app and your recent albums, top artists and playlists show up here.</p>
  {/if}
</div>

<style>
  /* Measured: 40 px side padding; 8 shortcut
     tiles 48 px tall in 4 columns (2 when the content is under 600 px) with 8 px gaps; 32 px down
     to the first shelf. */
  .page {
    height: 100%; overflow-y: auto; padding: var(--sp-24) var(--home-pad-x) var(--sp-32);
    container: main / inline-size; background: var(--panel);
  }
  .quick { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--sp-8); margin-bottom: var(--sp-32); }
  @container main (max-width: 600px) { .quick { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  /* Shortcut tiles are the reference's saturated blocks, cycling through the six tile colours. */
  .tile { position: relative; height: 48px; border-radius: var(--radius-card); background: var(--tile-1); overflow: hidden; }
  .tile:nth-child(6n + 2) { background: var(--tile-2); }
  .tile:nth-child(6n + 3) { background: var(--tile-3); }
  .tile:nth-child(6n + 4) { background: var(--tile-4); }
  .tile:nth-child(6n + 5) { background: var(--tile-5); }
  .tile:nth-child(6n + 6) { background: var(--tile-6); }
  .tile:hover { background-image: linear-gradient(var(--tinted), var(--tinted)); }
  .tile-main { display: flex; align-items: center; gap: var(--sp-8); width: 100%; height: 100%; text-align: left; }
  .name {
    margin-right: var(--sp-8); font-size: var(--fs-sm); line-height: var(--lh-sm); font-weight: var(--fw-bold); color: var(--text);
    display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  }
  .tile-play {
    position: absolute; right: 8px; top: 50%; translate: 0 -50%;
    width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center;
    background: var(--text); color: #000; opacity: 0; transition: opacity var(--dur-fast);
  }
  .tile:hover .tile-play, .tile-play:focus-visible { opacity: 1; }
  .empty { color: var(--text-2); max-width: 520px; line-height: 1.5; }
</style>
