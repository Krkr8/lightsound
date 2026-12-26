/** The "Add to playlist" popover (opened from a saved song's add button, or from a song's menu). */
class AddMenuStore {
  current = $state.raw<{ uris: string[]; left: number; top: number; opener: HTMLElement | null } | null>(null);

  /** Beside the button that opened it, or at a point (where the song's menu was). */
  open(uris: string[], at: HTMLElement | { x: number; y: number }): void {
    if (at instanceof HTMLElement) {
      const r = at.getBoundingClientRect();
      this.current = { uris, left: r.right - 300, top: r.top - 8, opener: at };
    } else this.current = { uris, left: at.x, top: at.y, opener: null };
  }
  close(): void {
    const opener = this.current?.opener;
    this.current = null;
    opener?.focus();
  }
}

export const addMenu = new AddMenuStore();
