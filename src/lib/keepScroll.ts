import type { Entry } from "./router.svelte";

/** Content that isn't there after this long won't come. */
const GIVE_UP_MS = 5000;

/** Svelte action for a page's scroller: remembers where the visit was scrolled to, and goes back there. */
export function keepScroll(node: HTMLElement, entry: Entry) {
  const target = entry.scroll;
  let restoring = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Lists come in after the page has opened: each time the content grows, try again.
  const grown = new MutationObserver(() => requestAnimationFrame(settle));
  const stop = () => {
    restoring = false;
    clearTimeout(timer);
    grown.disconnect();
    for (const e of ["wheel", "pointerdown", "keydown"]) node.removeEventListener(e, stop);
  };
  function settle() {
    if (!restoring) return;
    node.scrollTop = target;
    if (Math.abs(node.scrollTop - target) < 2) stop();
  }
  if (target > 0) {
    restoring = true;
    for (const e of ["wheel", "pointerdown", "keydown"]) node.addEventListener(e, stop, { passive: true });
    grown.observe(node, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] });
    timer = setTimeout(stop, GIVE_UP_MS);
    settle();
  }
  const onscroll = () => { if (!restoring) entry.scroll = node.scrollTop; };
  node.addEventListener("scroll", onscroll, { passive: true });
  return {
    /** Refining a search replaces the visit without a new page. */
    update(now: Entry) {
      entry = now;
      if (!restoring) entry.scroll = node.scrollTop;
    },
    destroy() {
      stop();
      node.removeEventListener("scroll", onscroll);
    },
  };
}
