/** The "Add to playlist" popover (opened from a saved song's add button). */
class AddMenuStore {
  current = $state<{ uri: string; x: number; y: number; opener: HTMLElement } | null>(null);

  open(uri: string, opener: HTMLElement): void {
    const r = opener.getBoundingClientRect();
    this.current = { uri, x: r.right, y: r.top, opener };
  }
  close(): void {
    const opener = this.current?.opener;
    this.current = null;
    opener?.focus();
  }
}

export const addMenu = new AddMenuStore();
