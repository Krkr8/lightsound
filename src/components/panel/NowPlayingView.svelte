<script lang="ts">
  import { untrack } from "svelte";
  import { api, type Artist } from "../../lib/ipc";
  import { catalogue } from "../../lib/catalogue";
  import { player } from "../../lib/player.svelte";
  import { queue } from "../../lib/queue.svelte";
  import { likes } from "../../lib/likes.svelte";
  import { plays } from "../../lib/plays.svelte";
  import { library } from "../../lib/library.svelte";
  import { notify } from "../../lib/notify.svelte";
  import { ui } from "../../lib/ui.svelte";
  import { router } from "../../lib/router.svelte";
  import { addOrSave, goToUri, nowPlayingSong, openSongMenu } from "../../lib/actions";
  import { bestImage, formatCount } from "../../lib/format";
  import { overlayScroll } from "../../lib/scrollbar";
  import Cover from "../Cover.svelte";
  import ArtistLinks from "../ArtistLinks.svelte";
  import SavedIcon from "../SavedIcon.svelte";
  import PanelHeader from "./PanelHeader.svelte";
  import QueueRow from "./QueueRow.svelte";

  const s = $derived(player.state);
  const liked = $derived(s.trackUri ? likes.has(s.trackUri) : false);
  // Primitives: the state object is replaced on every player event. The lookups follow the song on
  // screen, so a hidden window asks for nothing.
  const trackUri = $derived(player.state.trackUri);
  const shownUri = $derived(player.shown.trackUri);
  $effect(() => {
    const uri = shownUri;
    untrack(() => { if (uri) plays.ensure([uri]); });
  });
  const trackPlays = $derived(plays.get(trackUri));

  const artistId = $derived(player.shown.artistId);
  let listeners = $state<number | null>(null);
  $effect(() => {
    const id = artistId;
    listeners = null;
    if (id) catalogue.listeners(id).then((n) => { if (artistId === id) listeners = n; }, () => {});
  });

  const next = $derived(queue.data?.queue[0] ?? null);

  // "About the artist": the first artist of the song, fetched once per artist.
  const cache = new Map<string, Artist>();
  let artist = $state<Artist | null>(null);
  $effect(() => {
    const id = artistId;
    untrack(() => {
      if (!id) { artist = null; return; }
      if (cache.has(id)) { artist = cache.get(id)!; return; }
      catalogue.artist(id).then((a) => { cache.set(id, a); if (artistId === id) { artist = a; likes.ensure([a.uri]); } }, () => {});
    });
  });
  const following = $derived(artist ? likes.has(artist.uri) : false);
  async function follow() {
    if (!artist) return;
    try {
      const now = await likes.toggle(artist.uri);
      library.artistFollowed(artist, now);
    } catch (e) {
      notify.error(e);
    }
  }
</script>

<PanelHeader title={s.album ?? "Now playing"} titleRegion="npv-header-title:text" hoverClose />
<div class="body" use:overlayScroll>
  {#if s.trackUri}
    <button class="cover" aria-label="Go to album" disabled={!s.albumUri} onclick={() => goToUri(s.albumUri)}
      oncontextmenu={(e) => openSongMenu(e, nowPlayingSong(s))}>
      <Cover src={s.coverUrl} size={388} radius={0} region="npv-cover" />
    </button>
    <div class="info" role="presentation" oncontextmenu={(e) => openSongMenu(e, nowPlayingSong(s))}>
      <div class="text">
        <div class="title" data-region="npv-title:text">
          {#if s.albumUri}<button class="link" onclick={() => goToUri(s.albumUri)}>{s.title}</button>{:else}<span>{s.title}</span>{/if}
        </div>
        <div class="artists ellipsis" data-region="npv-artist:text"><ArtistLinks artists={s.artists} /></div>
        {#if trackPlays !== null}<div class="count">{formatCount(trackPlays)} plays</div>{/if}
      </div>
      <button class="add" aria-label={liked ? "Add to playlist" : "Add to Liked Songs"} data-region="npv-add"
        onclick={(e) => s.trackUri && addOrSave(s.trackUri, e.currentTarget)}>
        <SavedIcon saved={liked} size={24} />
      </button>
    </div>

    {#if artist}
      <section class="card bio" data-region="npv-bio">
        <h2 data-region="npv-bio-title:text">About the artist</h2>
        <button class="bio-main" onclick={() => artist && router.go({ name: "artist", id: artist.id })}>
          <span data-region="npv-bio-avatar"><Cover src={bestImage(artist.images)} size={80} radius={40} /></span>
          <span class="bio-name" data-region="npv-artist-link:text">{artist.name}</span>
        </button>
        {#if listeners !== null}<div class="count">{formatCount(listeners)} monthly listeners</div>{/if}
        <div class="bio-row">
          <span class="genres">{artist.genres.slice(0, 3).join(", ")}</span>
          <button class="follow" onclick={follow}>{following ? "Unfollow" : "Follow"}</button>
        </div>
      </section>
    {/if}

    {#if next}
      <section class="card">
        <div class="card-head">
          <h2>Next in queue</h2>
          <button class="open" onclick={() => (ui.rightTab = "queue")}>Open queue</button>
        </div>
        <ul><QueueRow track={next} /></ul>
      </section>
    {/if}
  {:else}
    <div class="empty">
      <h2>Nothing playing</h2>
      <p>Pick something to play and it shows up here.</p>
    </div>
  {/if}
</div>

<style>
  /* Measured: 388 px cover under the 64 px header; title block 40 px (24/700), artists 16 px;
     24 px add button; cards #1f1f1f, 8 px radius, 16 px padding, 24 px below the title block. */
  .body { flex: 1; min-height: 0; overflow-y: auto; padding: 0 var(--sp-16) var(--sp-16); }
  .cover { display: block; width: 100%; aspect-ratio: 1; border-radius: var(--radius); overflow: hidden; }
  .cover :global(img), .cover :global(.ph) { width: 100% !important; height: 100% !important; }
  .cover:disabled { opacity: 1; cursor: default; }
  .info { display: flex; align-items: center; gap: var(--sp-8); margin-top: var(--sp-16); }
  .text { flex: 1; min-width: 0; }
  .title { display: flex; align-items: center; height: 40px; font-size: var(--fs-xl); font-weight: var(--fw-bold); }
  .title > * { font-size: var(--fs-xl); line-height: var(--lh-xl); font-weight: var(--fw-bold); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .link { max-width: 100%; }
  .link:hover { text-decoration: underline; }
  .artists { font-size: var(--fs-md); line-height: var(--lh-md); color: var(--text-2); }
  .count { margin-top: var(--sp-4); font-size: var(--fs-sm); line-height: var(--lh-sm); color: var(--text-2); }
  .add { flex: none; width: 24px; height: 48px; padding: 12px 0; display: grid; place-items: center; gap: 8px; border-radius: var(--radius-pill); color: var(--text-2); }
  .add:hover { color: var(--text); transform: scale(var(--hover-scale)); }
  .card { margin-top: var(--sp-24); padding: var(--sp-16); border-radius: var(--radius); background: var(--elevated); }
  .card + .card { margin-top: var(--sp-16); }
  h2 { margin: 0; font-size: var(--fs-md); line-height: var(--lh-md); font-weight: var(--fw-bold); }
  .bio-main { display: flex; flex-direction: column; align-items: flex-start; gap: 21px; margin-top: var(--sp-16); text-align: left; }
  .bio-name { font-size: var(--fs-md); line-height: var(--lh-md); }
  .bio-main:hover .bio-name { text-decoration: underline; }
  .bio-row { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-12); margin-top: var(--sp-8); }
  .genres { font-size: var(--fs-sm); line-height: var(--lh-sm); color: var(--text-2); }
  .follow {
    flex: none; height: 32px; padding: 4px 16px; border-radius: var(--radius-pill); border: 1px solid rgba(255, 255, 255, 0.5);
    font-size: var(--fs-sm); font-weight: var(--fw-bold);
  }
  .follow:hover { border-color: var(--text); transform: scale(var(--hover-scale)); }
  .card-head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: var(--sp-8); }
  .open { font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--text-2); }
  .open:hover { color: var(--text); text-decoration: underline; }
  ul { margin: 0 calc(-1 * var(--sp-8)); padding: 0; }
  .empty { color: var(--text-2); line-height: 1.5; padding-top: var(--sp-16); }
  .empty h2 { color: var(--text); }
</style>
