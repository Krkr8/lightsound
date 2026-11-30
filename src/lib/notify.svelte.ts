/** The single toast at the bottom of the window. */
class NotifyStore {
  message = $state<string | null>(null);
  #timer: ReturnType<typeof setTimeout> | undefined;

  show = (msg: string): void => {
    this.message = msg.replace(/^Error: /, "");
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => (this.message = null), 5000);
  };
  error = (e: unknown): void => this.show(String(e));
}

export const notify = new NotifyStore();
