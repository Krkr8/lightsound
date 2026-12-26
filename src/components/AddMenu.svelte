<script lang="ts">
  import { Plus, Search, Check } from "@lucide/svelte";
  import { onMount } from "svelte";
  import { addMenu } from "../lib/addMenu.svelte";
  import { library } from "../lib/library.svelte";
  import { addToPlaylist, createPlaylist, setLiked } from "../lib/actions";
  import { likes } from "../lib/likes.svelte";
  import { holding } from "../lib/playlistSongs";
  import { imageFor } from "../lib/format";
  import Cover from "./Cover.svelte";
  import LikedArt from "./LikedArt.svelte";

  let el = $state<HTMLDivElement | null>(null);
  let q = $state("");
  const cur = $derived(addMenu.current!);
  const own = $derived(library.playlists.filter((p) => p.owner.id === library.me?.id));
  const mine = $derived(own.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase())));
  const top = $derived(Math.max(8, Math.min(cur.top, window.innerHeight - 420)));
  const left = $derived(Math.max(8, Math.min(cur.left, window.innerWidth - 308)));
  const liked = $derived(cur.uris.every((u) => likes.has(u)));
  /** How many of the songs each playlist has already, as far as that is known here. */
  let has = $state.raw(new Map<string, number>());
  // Not only when the menu opens: right after a start the playlists can still be on their way.
  $effect(() => {
    let open = true;
    void holding(own.map((p) => p.id), cur.uris).then((found) => { if (open) has = found; });
    return () => { open = false; };
  });

  onMount(() => {
    el?.querySelector("input")?.focus();
    likes.ensure(cur.uris);
    const down = (e: PointerEvent) => { if (el && !el.contains(e.target as Node)) addMenu.close(); };
    window.addEventListener("pointerdown", down);
    return () => window.removeEventListener("pointerdown", down);
  });
</script>

<svelte:window onkeydown={(e) => { if (e.key === "Escape") addMenu.close(); }} />

<div class="pop" role="dialog" aria-label="Add to playlist" bind:this={el} style:top="{top}px" style:left="{left}px">
  <div class="head">Add to playlist</div>
  <label class="find"><Search size={16} /><input bind:value={q} placeholder="Find a playlist" aria-label="Find a playlist" /></label>
  <button class="item" onclick={() => { const u = cur.uris; addMenu.close(); createPlaylist(u); }}>
    <span class="icon"><Plus size={20} /></span><span>New playlist</span>
  </button>
  <div class="list">
    <button class="item" onclick={() => { const u = cur.uris; addMenu.close(); setLiked(u, !liked); }}>
      <LikedArt size={32} radius={4} /><span class="ellipsis">Liked Songs</span>
      {#if liked}<span class="check" role="img" aria-label="Added"><Check size={12} strokeWidth={3} /></span>{/if}
    </button>
    {#each mine as pl (pl.id)}
      <button class="item" onclick={() => { const u = cur.uris; addMenu.close(); addToPlaylist(pl, u, has.get(pl.id) ?? 0); }}>
        <Cover src={imageFor(pl.images, 32)} size={32} /><span class="ellipsis">{pl.name}</span>
        {#if has.get(pl.id) === cur.uris.length}<span class="already">Already added</span>{/if}
      </button>
    {/each}
  </div>
</div>

<style>
  .pop {
    position: fixed; z-index: 70; width: 300px; max-height: 420px; display: flex; flex-direction: column;
    padding: 4px; border-radius: var(--radius-sm); background: #282828; box-shadow: var(--shadow-overlay);
  }
  .head { padding: 12px 12px 8px; font-size: var(--fs-sm); line-height: var(--lh-sm); font-weight: var(--fw-bold); }
  .find {
    display: flex; align-items: center; gap: 8px; margin: 0 8px 8px; height: 32px; padding: 0 8px;
    border-radius: var(--radius-sm); background: var(--tinted); color: var(--text-2);
  }
  .find input { flex: 1; min-width: 0; border: 0; outline: none; background: none; color: var(--text); font-size: var(--fs-sm); }
  .list { overflow-y: auto; min-height: 0; }
  .item {
    width: 100%; display: flex; align-items: center; gap: 12px; padding: 6px 8px; border-radius: var(--radius-xs);
    text-align: left; font-size: var(--fs-sm); line-height: var(--lh-sm); color: rgba(255, 255, 255, 0.9);
  }
  .item:hover { background: var(--tinted); }
  .item > :global(img), .item > :global(.liked), .icon { flex: none; width: 32px; height: 32px; }
  .icon { display: grid; place-items: center; border-radius: var(--radius-sm); background: var(--hover); }
  .already { flex: none; margin-left: auto; font-size: var(--fs-xs); color: var(--text-2); }
  .check {
    margin-left: auto; width: 16px; height: 16px; border-radius: 50%; display: grid; place-items: center;
    background: var(--accent); color: var(--accent-ink);
  }
</style>
