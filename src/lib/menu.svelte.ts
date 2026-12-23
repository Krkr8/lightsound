export interface MenuItem {
  label: string;
  action: () => void;
  disabled?: boolean;
  /** Draw a divider above this item. */
  divider?: boolean;
}

/** The one context menu that can be open at a time (rendered by ContextMenu.svelte in App). */
class MenuStore {
  current = $state<{ x: number; y: number; source: MenuItem[] | (() => MenuItem[]); opener?: HTMLElement } | null>(null);

  get items(): MenuItem[] {
    const source = this.current?.source ?? [];
    return typeof source === "function" ? source() : source;
  }

  /** `items` as a function keeps an open menu up to date. `opener` (a menu button) gets focus back when the menu is dismissed with Escape. */
  open(at: { clientX: number; clientY: number }, items: MenuItem[] | (() => MenuItem[]), opener?: HTMLElement): void {
    this.current = { x: at.clientX, y: at.clientY, source: items, opener };
  }
  close(): void {
    this.current = null;
  }
}

export const menu = new MenuStore();
