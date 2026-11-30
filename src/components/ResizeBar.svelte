<script lang="ts">
  /** A drag handle sitting in the gap between two panels (Spotify's LayoutResizer). */
  let { left, label, width, ondrag, region }: {
    /** Distance of the bar from the window's left edge, px. */
    left: number;
    label: string;
    /** The panel width when the drag starts. */
    width: number;
    /** Called with the pointer's horizontal travel since the drag started. */
    ondrag: (start: number, dx: number) => void;
    region?: string;
  } = $props();

  let startX = 0;
  let startW = 0;
  let dragging = $state(false);

  function down(e: PointerEvent) {
    dragging = true;
    startX = e.clientX;
    startW = width;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (dragging) ondrag(startW, e.clientX - startX);
  }
</script>

<div
  class="bar"
  class:dragging
  style:left="{left}px"
  role="separator"
  aria-orientation="vertical"
  aria-label={label}
  data-region={region}
  onpointerdown={down}
  onpointermove={move}
  onpointerup={() => (dragging = false)}
  onpointercancel={() => (dragging = false)}
></div>

<style>
  .bar {
    position: absolute; top: var(--topbar-h); bottom: calc(var(--player-h) + 2 * var(--gap));
    width: var(--gap); cursor: col-resize; z-index: 3;
  }
  .bar::after {
    content: ""; position: absolute; inset: 0 3px; border-radius: 1px;
    background: transparent; transition: background var(--dur-fast);
  }
  .bar:hover::after, .dragging::after { background: var(--text-3); }
</style>
