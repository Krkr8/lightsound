<script lang="ts">
  import { Play } from "@lucide/svelte";
  import type { Track } from "../../lib/ipc";
  import { menu } from "../../lib/menu.svelte";
  import { trackMenu, playInAlbum } from "../../lib/actions";
  import { imageForDisplay } from "../../lib/format";
  import Cover from "../Cover.svelte";
  import ArtistLinks from "../ArtistLinks.svelte";

  /** 64 px queue row: 48 px cover (play on hover), title, artists. */
  let { track: t, current = false, region }: { track: Track; current?: boolean; region?: string } = $props();
  const r = (s: string) => (region ? `${region}${s}` : undefined);
</script>

<li class="row" class:current data-region={r("")} oncontextmenu={(e) => { e.preventDefault(); menu.open(e, trackMenu(t)); }}>
  <span class="cover" data-region={r("-image")}>
    <Cover src={imageForDisplay(t.album?.images, 48)} size={48} />
    <button class="play" aria-label="Play {t.name}" onclick={() => playInAlbum(t)}><Play size={16} fill="currentColor" /></button>
  </span>
  <span class="text">
    <span class="name ellipsis" data-region={r("-title:text")}>{t.name}</span>
    <span class="artists ellipsis" data-region={r("-subtitle:text")}><ArtistLinks artists={t.artists} /></span>
  </span>
</li>

<style>
  .row { display: flex; align-items: center; gap: 8px 12px; height: 64px; padding: var(--sp-8); border-radius: var(--radius-card); list-style: none; }
  .row:hover { background: var(--tinted); }
  .cover { position: relative; flex: none; width: 48px; height: 48px; }
  .play { position: absolute; inset: 0; display: none; place-items: center; border-radius: 4px; background: rgba(0, 0, 0, 0.5); color: var(--text); }
  .row:hover .play { display: grid; }
  .text { display: flex; flex-direction: column; min-width: 0; }
  .name { font-size: var(--fs-md); line-height: var(--lh-md); font-weight: var(--fw-medium); }
  .current .name { color: var(--accent-hover); }
  .artists { font-size: var(--fs-sm); line-height: var(--lh-sm); color: var(--text-2); }
</style>
