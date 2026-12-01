import { api, type Queue } from "./ipc";
import { latestOnly } from "./async";

/** "Now playing" + "Next up", from the Web API queue endpoint. */
class QueueStore {
  data = $state<Queue | null>(null);
  loading = $state(false);
  error = $state<string | null>(null);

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
}

export const queue = new QueueStore();
