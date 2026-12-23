import { api, type Queue } from "./ipc";
import { latestOnly } from "./async";
import { notify } from "./notify.svelte";

/** Spotify's queue answer lags a little behind a play request. */
const SETTLE_MS = 1000;

/** "Now playing" + "Next up", from the Web API queue endpoint. */
class QueueStore {
  data = $state<Queue | null>(null);
  loading = $state(false);
  error = $state<string | null>(null);
  shuffling = $state(false);

  #load = latestOnly(
    () => api.queue({ automatic: true }),
    (q) => {
      this.data = q;
      this.error = null;
      this.loading = false;
    },
    (e) => {
      this.error = String(e).replace(/^Error: /, "");
      this.loading = false;
    },
  );

  refresh(): void {
    this.loading = true;
    this.#load();
  }

  async shuffle(): Promise<void> {
    if (this.shuffling) return;
    this.shuffling = true;
    try {
      await api.shuffleQueue();
      await new Promise((r) => setTimeout(r, SETTLE_MS));
      this.refresh();
    } catch (e) {
      notify.error(e);
    } finally {
      this.shuffling = false;
    }
  }
}

export const queue = new QueueStore();
