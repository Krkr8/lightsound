/** Dialogs that any part of the app can open; App.svelte shows them. */

export interface Question { title: string; text: string; action: string }

class ConfirmStore {
  current = $state.raw<(Question & { answer(yes: boolean): void }) | null>(null);

  /** Asks before something that can't be taken back. False when it is dismissed. */
  ask(q: Question): Promise<boolean> {
    this.current?.answer(false);
    return new Promise((resolve) => {
      this.current = { ...q, answer: (yes) => { this.current = null; resolve(yes); } };
    });
  }
}
export const confirm = new ConfirmStore();

export interface PlaylistDetails { id: string; name: string; description: string }

class EditPlaylistStore {
  current = $state.raw<PlaylistDetails | null>(null);
  open(p: PlaylistDetails): void {
    this.current = p;
  }
  close(): void {
    this.current = null;
  }
}
export const editPlaylist = new EditPlaylistStore();
