<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { GripVertical } from "@lucide/svelte";
  import type { Track } from "../../lib/ipc";
  import { queue } from "../../lib/queue.svelte";
  import { dropIndex, edgeScroll, rowKeys, stepAside } from "../../lib/reorder";
  import QueueRow from "./QueueRow.svelte";

  /**
   * The upcoming songs, dragged into another order. Pointer events rather than HTML drag and drop:
   * the Windows shell takes those events for itself.
   */
  let { songs }: { songs: Track[] } = $props();

  const ROW = 64;
  /** Less movement than this is a click. */
  const THRESHOLD = 5;
  const LAND_MS = 140;

  const keys = $derived(rowKeys(songs.map((t) => t.uri)));
  let list = $state<HTMLUListElement | null>(null);
  /** The row being dragged: where it came from, how far it is from there, and where it would land. */
  let drag = $state.raw<{ from: number; dy: number; to: number; landing: boolean } | null>(null);
  let said = $state("");

  let press: { id: number; from: number; x: number; y: number; scroll: number } | null = null;
  let pointerY = 0;
  let frame = 0;
  let land: ReturnType<typeof setTimeout> | undefined;

  const scroller = () => list?.closest<HTMLElement>(".os") ?? null;

  // The song changed, or the list was read again: the row under the pointer is another one now.
  $effect(() => { void songs; stop(); });
  onDestroy(stop);

  function stop() {
    clearTimeout(land);
    cancelAnimationFrame(frame);
    if (press && list?.hasPointerCapture(press.id)) list.releasePointerCapture(press.id);
    press = null;
    drag = null;
  }

  function down(e: PointerEvent) {
    const target = e.target as HTMLElement;
    const row = target.closest<HTMLElement>("[data-row]");
    // A finger scrolls the list; it drags by the grip.
    if (!row || e.button !== 0 || !e.isPrimary || press || drag || queue.shuffling) return;
    if (e.pointerType === "touch" && !target.closest(".grip")) return;
    press = { id: e.pointerId, from: Number(row.dataset.row), x: e.clientX, y: e.clientY, scroll: scroller()?.scrollTop ?? 0 };
  }

  function move(e: PointerEvent) {
    if (!press || e.pointerId !== press.id) return;
    // The button was let go outside the window.
    if (e.buttons === 0) return stop();
    pointerY = e.clientY;
    if (!drag) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < THRESHOLD) return;
      list!.setPointerCapture(press.id);
      frame = requestAnimationFrame(autoScroll);
    }
    follow();
  }

  function follow() {
    if (!press) return;
    const moved = pointerY - press.y + ((scroller()?.scrollTop ?? 0) - press.scroll);
    const dy = Math.max(-press.from * ROW, Math.min((songs.length - 1 - press.from) * ROW, moved));
    drag = { from: press.from, dy, to: dropIndex(press.from, dy, ROW, songs.length), landing: false };
  }

  function autoScroll() {
    const s = scroller();
    if (!s || !drag || drag.landing) return;
    const box = s.getBoundingClientRect();
    const by = edgeScroll(pointerY, box.top, box.bottom);
    if (by) {
      const before = s.scrollTop;
      s.scrollTop += by;
      if (s.scrollTop !== before) follow();
    }
    frame = requestAnimationFrame(autoScroll);
  }

  function up(e: PointerEvent) {
    if (!press || e.pointerId !== press.id) return;
    if (!drag) { press = null; return; }
    const { from, to } = drag;
    // The click that follows belongs to the drag, not to the button under the pointer.
    const swallow = (c: Event) => { c.stopPropagation(); c.preventDefault(); };
    window.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", swallow, { capture: true }));
    cancelAnimationFrame(frame);
    press = null;
    drag = { from, to, dy: (to - from) * ROW, landing: true };
    land = setTimeout(() => {
      drag = null;
      queue.move(from, to);
    }, LAND_MS);
  }

  function keydown(e: KeyboardEvent) {
    if (e.key === "Escape" && drag) {
      e.stopPropagation();
      stop();
    }
  }

  /** The grip has the focus: the arrow keys move its song. */
  async function gripKey(e: KeyboardEvent, i: number) {
    const to = e.key === "ArrowUp" ? i - 1 : e.key === "ArrowDown" ? i + 1 : -1;
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !(e.key === "ArrowUp" || e.key === "ArrowDown")) return;
    e.preventDefault();
    if (to < 0 || to >= songs.length || drag || queue.shuffling) return;
    const name = songs[i].name;
    queue.move(i, to);
    said = `${name}, position ${to + 1} of ${songs.length}`;
    await tick();
    const grip = list?.querySelector<HTMLElement>(`[data-row="${to}"] .grip`);
    grip?.focus();
    grip?.scrollIntoView({ block: "nearest" });
  }

  function place(i: number): string | undefined {
    if (!drag) return undefined;
    const y = i === drag.from ? drag.dy : stepAside(i, drag.from, drag.to) * ROW;
    return y ? `transform: translateY(${y}px)` : undefined;
  }
</script>

<svelte:window onkeydowncapture={keydown} onblur={() => { if (press) stop(); }} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<ul bind:this={list} class:dragging={drag} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={stop}
  ondragstart={(e) => e.preventDefault()}>
  {#each songs as t, i (keys[i])}
    <div class="slot" class:held={drag?.from === i} class:landing={drag?.from === i && drag.landing} style={place(i)} data-row={i} role="presentation">
      <QueueRow track={t}>
        {#snippet grip()}
          <button class="grip" aria-label="Move {t.name}" aria-describedby="queue-move-help" onkeydown={(e) => gripKey(e, i)}>
            <GripVertical size={16} />
          </button>
        {/snippet}
      </QueueRow>
    </div>
  {/each}
</ul>
<span id="queue-move-help" class="sr">Drag it, or use the up and down arrow keys.</span>
<span class="sr" role="status">{said}</span>

<style>
  ul { margin: 0; padding: 0; }
  .slot { position: relative; border-radius: var(--radius-card); }
  .dragging { cursor: grabbing; user-select: none; }
  .dragging .slot { transition: transform 0.14s ease; }
  .dragging .slot :global(*) { pointer-events: none; }
  .dragging .held { z-index: 1; transition: none; background: var(--elevated); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5); }
  .dragging .landing { transition: transform 0.14s ease; }
  .grip {
    flex: none; display: grid; place-items: center; width: 24px; height: 48px; margin-left: auto;
    color: var(--text-2); cursor: grab; opacity: 0; touch-action: none;
  }
  .slot:hover .grip, .grip:focus-visible, .held .grip { opacity: 1; }
  .grip:hover { color: var(--text); }
  .dragging .slot:not(.held) .grip { opacity: 0; }
  @media (hover: none) { .grip { opacity: 1; } }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
