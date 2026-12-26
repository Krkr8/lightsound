// Spotify-style tooltips for anything with a title and for icon-only buttons (their aria-label).

type Rect = { left: number; top: number; right: number; bottom: number; width: number; height: number };
const GAP = 8;
const EDGE = 8;

export function tipPosition(anchor: Rect, w: number, h: number, vp: { width: number; height: number }) {
  const centre = anchor.left + anchor.width / 2;
  const left = Math.round(Math.min(vp.width - EDGE - w, Math.max(EDGE, centre - w / 2)));
  const above = anchor.top - GAP - h;
  if (above >= EDGE) return { left, top: Math.round(above), placement: "top" as const };
  return { left, top: Math.round(anchor.bottom + GAP), placement: "bottom" as const };
}

/** Installs the one tooltip on the document; returns an uninstall function. */
export function installTooltips(delay = 500): () => void {
  const tip = document.createElement("div");
  tip.className = "tooltip";
  document.body.appendChild(tip);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let current: HTMLElement | null = null;

  const textOf = (el: HTMLElement): string | null => {
    if (el.dataset.tip) return el.dataset.tip;
    const title = el.getAttribute("title");
    if (title) {
      el.dataset.tip = title; // keep the text, drop the native tooltip
      el.removeAttribute("title");
      return title;
    }
    if (el.tagName === "BUTTON" && !(el.textContent ?? "").trim()) return el.getAttribute("aria-label");
    return null;
  };
  const hide = () => {
    clearTimeout(timer);
    current = null;
    tip.classList.remove("show");
    tip.removeAttribute("role"); // an empty one has nothing to tell a screen reader
  };
  const over = (e: PointerEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[title], [data-tip], button[aria-label]");
    if (el === current) return;
    hide();
    if (!el) return;
    const text = textOf(el);
    if (!text) return;
    current = el;
    timer = setTimeout(() => {
      if (current !== el || !el.isConnected) return;
      tip.textContent = text;
      tip.setAttribute("role", "tooltip");
      const pos = tipPosition(el.getBoundingClientRect(), tip.offsetWidth, tip.offsetHeight, { width: innerWidth, height: innerHeight });
      tip.style.left = `${pos.left}px`;
      tip.style.top = `${pos.top}px`;
      tip.classList.add("show");
    }, delay);
  };
  document.addEventListener("pointerover", over);
  document.addEventListener("pointerdown", hide, true);
  window.addEventListener("blur", hide);
  return () => {
    hide();
    document.removeEventListener("pointerover", over);
    document.removeEventListener("pointerdown", hide, true);
    window.removeEventListener("blur", hide);
    tip.remove();
  };
}
