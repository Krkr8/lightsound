<script lang="ts">
  import { Plus, Search, Check } from "@lucide/svelte";
  import { onMount } from "svelte";
  import { addMenu } from "../lib/addMenu.svelte";
  import { library } from "../lib/library.svelte";
  import { addTrackToPlaylist, createPlaylist, toggleLikedSong } from "../lib/actions";
  import { imageForDisplay } from "../lib/format";
  import Cover from "./Cover.svelte";
  import LikedArt from "./LikedArt.svelte";

  let el = $state<HTMLDivElement | null>(null);
  let q = $state("");
  const cur = $derived(addMenu.current!);
  const mine = $derived(
    library.playlists.filter((p) => p.owner.id === library.me?.id && p.name.toLowerCase().includes(q.trim().toLowerCase())),
  );
  const top = $derived(Math.max(8, Math.min(cur.y - 8, window.innerHeight - 420)));
  const left = $derived(Math.max(8, Math.min(cur.x - 300, window.innerWidth - 308)));

  onMount(() => {
    el?.querySelector("input")?.focus();
    const down = (e: PointerEvent) => { if (el && !el.contains(e.target as Node)) addMenu.close(); };
    window.addEventListener("pointerdown", down);
    return () => window.removeEventListener("pointerdown", down);
  });
</script>

<svelte:window onkeydown={(e) => { if (e.key === "Escape") addMenu.close(); }} />

<div class="pop" role="dialog" aria-label="Add to playlist" bind:this={el} style:top="{top}px" style:left="{left}px">
  <div class="head">Add to playlist</div>
  <label class="find"><Search size={16} /><input bind:value={q} placeholder="Find a playlist" aria-label="Find a playlist" /></label>
  <button class="item" onclick={() => { const u = cur.uri; addMenu.close(); createPlaylist(u); }}>
    <span class="icon"><Plus size={20} /></span><span>New playlist</span>
  </button>
  <div class="list">
    <button class="item" onclick={() => { const u = cur.uri; addMenu.close(); toggleLikedSong(u); }}>
      <LikedArt size={32} radius={4} /><span class="ellipsis">Liked Songs</span>
      <span class="check"><Check size={12} strokeWidth={3} /></span>
    </button>
    {#each mine as pl (pl.id)}
      <button class="item" onclick={() => { const u = cur.uri; addMenu.close(); addTrackToPlaylist(pl, u); }}>
        <Cover src={imageForDisplay(pl.images, 32)} size={32} /><span class="ellipsis">{pl.name}</span>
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
  .check {
    margin-left: auto; width: 16px; height: 16px; border-radius: 50%; display: grid; place-items: center;
    background: var(--accent); color: var(--accent-ink);
  }
</style>
