<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../lib/ipc";
  import { router, type HomeSection } from "../lib/router.svelte";
  import { home } from "../lib/home.svelte";
  import { recentAlbums } from "../lib/collections";
  import { imageFor, joinArtists } from "../lib/format";
  import { openSongMenu, playInAlbum, run } from "../lib/actions";
  import { albumItem, artistItem } from "../lib/itemMenu";
  import { overlayScroll } from "../lib/scrollbar";
  import Card from "../components/Card.svelte";
  import CardGrid from "../components/CardGrid.svelte";
  import { keepScroll } from "../lib/keepScroll";

  const entry = router.entry;
  /** "Show all" from a home shelf: every item of that shelf in a grid. */
  let { id }: { id: HomeSection } = $props();
  onMount(() => home.load());
  const titles: Record<HomeSection, string> = { recent: "Recently played", artists: "Your top artists", tracks: "Your top songs" };
</script>

<div class="page" use:overlayScroll use:keepScroll={entry}>
  <h1>{titles[id]}</h1>
  <CardGrid label={titles[id]}>
    {#if id === "recent"}
      {#each recentAlbums(home.history, 50) as al (al.uri)}
        <Card title={al.name} subtitle="Album" image={imageFor(al.images, 200)}
          onclick={() => router.go({ name: "album", id: al.id })} onplay={() => run(api.playContext(al.uri))}
          item={albumItem(al)} />
      {/each}
    {:else if id === "artists"}
      {#each home.topArtists as a (a.id)}
        <Card title={a.name} subtitle="Artist" image={imageFor(a.images, 200)} round
          onclick={() => router.go({ name: "artist", id: a.id })} onplay={() => run(api.playContext(a.uri))}
          item={artistItem(a)} />
      {/each}
    {:else}
      {#each home.topTracks as t (t.uri)}
        <Card title={t.name} subtitle={joinArtists(t.artists)} image={imageFor(t.album?.images, 200)}
          onclick={() => t.album?.id ? router.go({ name: "album", id: t.album.id }) : playInAlbum(t)} onplay={() => playInAlbum(t)}
          oncontextmenu={(e) => openSongMenu(e, t)} />
      {/each}
    {/if}
  </CardGrid>
</div>

<style>
  .page { height: 100%; overflow-y: auto; padding: 24px var(--home-pad-x) 32px; container: main / inline-size; }
  h1 { margin: 16px 0 24px; font-size: var(--fs-2xl); line-height: var(--lh-2xl); font-weight: var(--fw-bold); }
</style>
