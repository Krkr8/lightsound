<script lang="ts">
  import { untrack } from "svelte";
  import { isEpisode } from "../../core/models";
  import { api, type Lyrics } from "../lib/ipc";
  import { player, positionAt } from "../lib/player.svelte";
  import { followSong } from "../lib/songClock";
  import { page } from "../lib/page.svelte";
  import { ui } from "../lib/ui.svelte";
  import { activeLine, parseLrc, plainLines, type LyricLine } from "../lib/lrc";
  import { coverColor, lyricsPalette } from "../lib/coverColor";
  import { overlayScroll } from "../lib/scrollbar";
  import { seekTo } from "../lib/playback";

  /**
   * Laid out like Spotify 1.2.95's: lines inset 64 px, 48 px bold, 0.6 em apart, on a background taken from
   * the cover. Lines already sung and the current line are white; lines still to come use a light tint of the
   * background. `over`: full screen, where the cover itself is the background.
   */
  let { over = false }: { over?: boolean } = $props();

  type View =
    | { kind: "none-playing" }
    | { kind: "loading" }
    | { kind: "error" }
    | { kind: "missing" }
    | { kind: "episode" }
    | { kind: "instrumental" }
    | { kind: "synced"; lines: LyricLine[] }
    | { kind: "plain"; lines: string[] };

  let view = $state<View>({ kind: "loading" });
  let attempt = $state(0);
  let palette = $state(lyricsPalette(null));
  let scroller = $state<HTMLDivElement | null>(null);
  let lineEls: HTMLElement[] = $state([]);

  const s = $derived(player.state);
  // Primitives, so the effects below re-run only when the song or cover really changes (the
  // state object is replaced on every player event).
  const trackUri = $derived(player.shown.trackUri);
  const coverUrl = $derived(player.state.coverUrl);
  const narrow = $derived(!over && ui.widths.main < 600);

  function toView(l: Lyrics | null): View {
    if (!l) return { kind: "missing" };
    if (l.synced) {
      const lines = parseLrc(l.synced);
      if (lines.length) return { kind: "synced", lines };
    }
    if (l.plain) return { kind: "plain", lines: plainLines(l.plain) };
    return l.instrumental ? { kind: "instrumental" } : { kind: "missing" };
  }

  // Load lyrics whenever the song changes (or Retry is pressed).
  $effect(() => {
    const uri = trackUri;
    void attempt;
    untrack(() => {
      if (!uri || !s.title) {
        view = { kind: "none-playing" };
        return;
      }
      if (isEpisode(uri)) {
        view = { kind: "episode" };
        return;
      }
      view = { kind: "loading" };
      const req = { uri, artist: s.artists[0]?.name ?? "", title: s.title, album: s.album ?? "", durationMs: s.durationMs };
      api.lyrics(req).then(
        (l) => { if (trackUri === uri) view = toView(l); },
        () => { if (trackUri === uri) view = { kind: "error" }; },
      );
    });
  });

  $effect(() => {
    const url = coverUrl;
    untrack(() => {
      if (!url) { palette = lyricsPalette(null); return; }
      coverColor(url).then((rgb) => { if (player.state.coverUrl === url) palette = lyricsPalette(rgb); });
    });
  });

  // Wakes when the next line starts, not on a fixed clock: exact, and idle in between.
  let active = $state(-1);
  $effect(() => {
    const lines = view.kind === "synced" ? view.lines : null;
    const state = player.state;
    if (!page.visible) return;
    const update = () => { active = lines ? activeLine(lines, positionAt(state, Date.now())) : -1; };
    update();
    if (lines) return followSong(state, (ms) => lines[activeLine(lines, ms) + 1]?.timeMs ?? null, update);
  });

  // Keep the sung line in view, unless the user scrolled in the last few seconds.
  let userScrollAt = 0;
  $effect(() => {
    const i = active;
    untrack(() => {
      const el = lineEls[i];
      if (!scroller || !el || Date.now() - userScrollAt < 4000) return;
      scroller.scrollTo({ top: Math.max(0, el.offsetTop - scroller.clientHeight * 0.3), behavior: "smooth" });
    });
  });

  function seek(ms: number) {
    userScrollAt = 0;
    seekTo(ms);
  }
</script>

<div class="lyrics" class:narrow class:over role="region" aria-label="Lyrics" bind:this={scroller} use:overlayScroll
  onwheel={() => (userScrollAt = Date.now())} ontouchmove={() => (userScrollAt = Date.now())}
  style:--ly-bg={palette.background} style:--ly-active={palette.active} style:--ly-inactive={palette.inactive}>
  {#if view.kind === "synced"}
    <div class="lines" data-region="ly-lines">
      {#each view.lines as line, i (i)}
        <button class="line" class:past={i < active} class:current={i === active} bind:this={lineEls[i]}
          data-region={i === 0 ? "ly-line" : undefined} onclick={() => seek(line.timeMs)}>
          {line.text || "♪"}
        </button>
      {/each}
    </div>
    <p class="credit">Lyrics provided by LRCLIB</p>
  {:else if view.kind === "plain"}
    <p class="note">These lyrics aren't synced to the song.</p>
    <div class="lines" data-region="ly-lines">
      {#each view.lines as line, i (i)}
        {#if line}<p class="line static" data-region={i === 0 ? "ly-line" : undefined}>{line}</p>{:else}<div class="break"></div>{/if}
      {/each}
    </div>
    <p class="credit">Lyrics provided by LRCLIB</p>
  {:else if view.kind !== "loading"}
    <div class="message">
      <h2>
        {#if view.kind === "none-playing"}Play a song to see its lyrics
        {:else if view.kind === "instrumental"}This song is instrumental
        {:else if view.kind === "episode"}Podcasts don't have lyrics
        {:else if view.kind === "error"}Couldn't load lyrics
        {:else}No lyrics for this song yet{/if}
      </h2>
      {#if view.kind === "error"}<button class="retry" onclick={() => attempt++}>Try again</button>{/if}
    </div>
  {/if}
</div>

<style>
  .lyrics {
    height: 100%; overflow-y: auto; padding: 64px 64px 0;
    background: var(--ly-bg); color: var(--ly-inactive);
    transition: background-color var(--dur-slow);
  }
  .lyrics.over { padding: 0; --ly-bg: transparent !important; --ly-active: #fff !important; --ly-inactive: rgba(255, 255, 255, 0.45) !important; }
  .lyrics.narrow { padding: 32px 32px 0; }
  .lines { display: flex; flex-direction: column; align-items: flex-start; }
  .line {
    display: block; width: 100%; margin: 0 0 0.6em; padding: 0; text-align: start;
    font-size: 48px; font-weight: var(--fw-bold); line-height: normal; color: var(--ly-inactive);
    transition: color var(--dur-med);
  }
  .narrow .line { font-size: var(--fs-2xl); }
  .line.past, .line.current, .line.static { color: var(--ly-active); }
  button.line:hover { color: var(--ly-active); text-decoration: underline; text-decoration-thickness: 3px; }
  .break { height: 0.6em; font-size: 48px; }
  .note { margin: 0 0 var(--sp-24); font-size: var(--fs-sm); color: var(--ly-active); opacity: 0.7; }
  .credit { margin: var(--sp-24) 0 0; padding-bottom: 64px; font-size: var(--fs-sm); font-weight: var(--fw-bold); color: var(--ly-active); }
  .message { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--sp-24); text-align: center; }
  .message h2 { margin: 0; font-size: var(--fs-2xl); line-height: var(--lh-2xl); font-weight: var(--fw-bold); color: var(--ly-active); }
  .retry {
    height: 48px; padding: 0 var(--sp-32); border-radius: var(--radius-pill);
    background: var(--text); color: #000; font-size: var(--fs-md); font-weight: var(--fw-bold);
  }
  .retry:hover { transform: scale(var(--hover-scale)); }
</style>
