<script lang="ts">
  import type { SongList } from "../lib/songList.svelte";

  /** What a song list has to say about itself: loading, how far a search got, what went wrong. */
  let { list, all, query, found, missing = 0, onretry }: {
    list: Pick<SongList<unknown>, "items" | "total" | "complete" | "loading" | "error">;
    /** Every song is needed, for a search or a sort order. */
    all: boolean;
    query: string;
    /** Songs shown. */
    found: number;
    /** Entries Spotify counts but sends no details for. */
    missing?: number;
    onretry: () => void;
  } = $props();

  const searching = $derived(query.trim() !== "");
  const share = $derived(`${list.items.length} of ${list.total ?? 0} songs`);
</script>

{#if list.error}
  <p class="note" role="status">
    {#if !list.items.length}Couldn't load the songs.{:else if all}{searching ? "Searched" : "Sorted"} only {share}.{:else}Couldn't load more songs.{/if}
    {list.error}
    <button class="retry" onclick={onretry}>Try again</button>
  </p>
{:else if all && !list.complete}
  <p class="note" role="status">{searching ? "Searched" : "Loaded"} {share}…</p>
{:else if list.loading}
  <p class="note">Loading songs…</p>
{:else if searching && found === 0}
  <p class="note" role="status">No songs match "{query.trim()}".</p>
{:else if missing > 0}
  <p class="note">{missing === 1 ? "1 entry" : `${missing} entries`} of this playlist can't be shown. Spotify sends no details about {missing === 1 ? "it" : "them"}.</p>
{/if}

<style>
  .note { margin: 0 var(--spacing) 16px; color: var(--text-2); font-size: var(--fs-sm); line-height: 1.5; }
  .retry { text-decoration: underline; color: var(--text); }
</style>
