export interface MenuItem {
  label: string;
  action: () => void;
  disabled?: boolean;
  /** Draw a divider above this item. */
  divider?: boolean;
}

/** The one context menu that can be open at a time (rendered by ContextMenu.svelte in App). */
class MenuStore {
  current = $state<{ x: number; y: number; items: MenuItem[]; opener?: HTMLElement } | null>(null);

  /** `opener` (a menu button) gets focus back when the menu is dismissed with Escape. */
  open(at: { clientX: number; clientY: number }, items: MenuItem[], opener?: HTMLElement): void {
    this.current = { x: at.clientX, y: at.clientY, items, opener };
  }
  close(): void {
    this.current = null;
  }
}

export const menu = new MenuStore();
