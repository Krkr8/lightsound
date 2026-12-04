/** What `visibleInterval` needs from the document. */
export type VisibilitySource = Pick<EventTarget, "addEventListener" | "removeEventListener"> & {
  readonly visibilityState: DocumentVisibilityState;
};

/**
 * `setInterval` that runs only while the page is visible, and calls `fn` straight away when it
 * becomes visible again. A page playing audio isn't throttled when hidden, so a plain interval
 * would keep re-rendering while the window sits in the tray. Returns a function that stops it.
 */
export function visibleInterval(fn: () => void, ms: number, doc: VisibilitySource = document): () => void {
  let timer: ReturnType<typeof setInterval> | null = null;
  const sync = () => {
    if (doc.visibilityState === "visible") {
      if (timer !== null) return;
      fn();
      timer = setInterval(fn, ms);
    } else if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };
  if (doc.visibilityState === "visible") timer = setInterval(fn, ms);
  doc.addEventListener("visibilitychange", sync);
  return () => {
    doc.removeEventListener("visibilitychange", sync);
    if (timer !== null) clearInterval(timer);
    timer = null;
  };
}
