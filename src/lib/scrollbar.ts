// Overlay scrollbar (Spotify draws its own on top of the content, so lists keep their full width).

export const MIN_THUMB = 24;

/** Thumb box relative to the top of the scroll area, or null when the content fits. */
export function thumbGeometry(scrollTop: number, scrollHeight: number, clientHeight: number): { top: number; height: number } | null {
  if (scrollHeight <= clientHeight + 1) return null;
  const height = Math.max(MIN_THUMB, Math.round((clientHeight * clientHeight) / scrollHeight));
  const top = Math.round(((clientHeight - height) * scrollTop) / (scrollHeight - clientHeight));
  return { top, height };
}

/** Svelte action: hides the native scrollbar of `node` and shows a thumb over it on hover/scroll. */
export function overlayScroll(node: HTMLElement) {
  node.classList.add("os");
  const thumb = document.createElement("div");
  thumb.className = "os-thumb";
  document.body.appendChild(thumb);
  let hovering = false;
  let dragging = false;
  let fade: ReturnType<typeof setTimeout> | undefined;

  const update = () => {
    const g = thumbGeometry(node.scrollTop, node.scrollHeight, node.clientHeight);
    const r = node.getBoundingClientRect();
    if (!g || !(hovering || dragging) || r.width === 0) {
      thumb.classList.remove("show");
      return;
    }
    thumb.style.top = `${r.top + g.top}px`;
    thumb.style.left = `${r.right - 12}px`;
    thumb.style.height = `${g.height}px`;
    thumb.classList.add("show");
  };
  const onScroll = () => {
    hovering = true;
    clearTimeout(fade);
    update();
    if (!node.matches(":hover")) fade = setTimeout(() => { hovering = false; update(); }, 800);
  };
  const enter = () => { hovering = true; update(); };
  const leave = () => { hovering = false; update(); };
  let startY = 0;
  let startTop = 0;
  const down = (e: PointerEvent) => {
    dragging = true;
    startY = e.clientY;
    startTop = node.scrollTop;
    thumb.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const move = (e: PointerEvent) => {
    if (!dragging) return;
    const g = thumbGeometry(node.scrollTop, node.scrollHeight, node.clientHeight);
    if (!g) return;
    const ratio = (node.scrollHeight - node.clientHeight) / (node.clientHeight - g.height);
    node.scrollTop = startTop + (e.clientY - startY) * ratio;
  };
  const up = () => { dragging = false; update(); };

  node.addEventListener("scroll", onScroll, { passive: true });
  node.addEventListener("pointerenter", enter);
  node.addEventListener("pointerleave", leave);
  thumb.addEventListener("pointerenter", enter);
  thumb.addEventListener("pointerdown", down);
  thumb.addEventListener("pointermove", move);
  thumb.addEventListener("pointerup", up);
  const ro = new ResizeObserver(update);
  ro.observe(node);
  if (node.firstElementChild) ro.observe(node.firstElementChild);

  return {
    destroy() {
      clearTimeout(fade);
      ro.disconnect();
      node.removeEventListener("scroll", onScroll);
      node.removeEventListener("pointerenter", enter);
      node.removeEventListener("pointerleave", leave);
      thumb.remove();
    },
  };
}
