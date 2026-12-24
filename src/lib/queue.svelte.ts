import { api, playRequests, type Queue } from "./ipc";
import { latestOnly } from "./async";
import { notify } from "./notify.svelte";
import { moveItem } from "./reorder";

/** Spotify's queue answer lags a little behind a play request. */
const SETTLE_MS = 1000;
/** Songs added on another device show up after this long at the latest. */
export const QUEUE_FRESH_MS = 10 * 60_000;
/** Spotify tells at most 20 songs; with fewer than this left, it is asked for the ones after. */
const LOW = 8;
const FULL = 19;

/** "Now playing" + "Next up", from the Web API queue endpoint. */
export class QueueStore {
  data = $state.raw<Queue | null>(null);
  loading = $state(false);
  error = $state<string | null>(null);
  shuffling = $state(false);
  /** When `data` was read, how many play requests came before it, and whether it was cut off at 20 songs. */
  #read = { at: 0, plays: -1, cut: false };
  /** The last request: how many play requests came before it, and the song it was made for. */
  #asked = { plays: -1, uri: null as string | null, again: false };
  #changed: ReturnType<typeof setTimeout> | undefined;
  /** Moves not sent yet: they wait for the request before them. `shown` is the order they start from. */
  #moves: { shown: string[]; list: [number, number][] } | null = null;
  #sending = false;
  #refreshAfter = false;

  #load = latestOnly(
    () => api.queue({ automatic: true }),
    (q) => {
      const { plays, uri, again } = this.#asked;
      const started = plays !== this.#read.plays && this.#read.plays >= 0;
      this.data = q;
      this.#read = { at: Date.now(), plays, cut: q.queue.length >= FULL };
      this.error = null;
      this.loading = false;
      // Right after something was started here, Spotify can still answer with the queue from before.
      if (started && !again && uri && q.currently_playing?.uri !== uri) this.changed();
    },
    (e) => {
      this.error = String(e).replace(/^Error: /, "");
      this.loading = false;
    },
  );

  refresh(uri: string | null = this.#asked.uri, again = false): void {
    // An answer now could still show the order from before the move.
    if (this.#sending) { this.#refreshAfter = true; return; }
    clearTimeout(this.#changed);
    this.loading = true;
    this.#asked = { plays: playRequests.count, uri, again };
    this.#load();
  }

  /** What was read no longer holds (shuffle or repeat was switched): reads it again once Spotify has settled. */
  changed(): void {
    this.#read.at = 0;
    clearTimeout(this.#changed);
    this.#changed = setTimeout(() => this.refresh(undefined, true), SETTLE_MS);
  }

  /** The panel shows the queue with `uri` playing: asks Spotify only when that can't be known from here. */
  show(uri: string | null): void {
    const q = this.data;
    const known = q && Date.now() - this.#read.at < QUEUE_FRESH_MS && this.#read.plays === playRequests.count;
    if (known && q.currently_playing?.uri === uri) return;
    if (known && uri && q.queue[0]?.uri === uri && !this.shuffling) {
      const left = q.queue.slice(1);
      this.data = { currently_playing: q.queue[0], queue: left };
      const waiting = this.#moves;
      if (waiting?.list.every((m) => Math.min(...m) > 0))
        this.#moves = { shown: waiting.shown.slice(1), list: waiting.list.map(([a, b]) => [a - 1, b - 1]) };
      if (left.length > (this.#read.cut ? LOW : 0)) return;
    }
    // The panel and the view in it both ask when they open.
    if (!this.#load.pending || this.#asked.plays !== playRequests.count || this.#asked.uri !== uri) this.refresh(uri);
  }

  /** Moves a song; the list shows it at once. Moves made while one is being sent go out together after it. */
  move(from: number, to: number): void {
    const q = this.data;
    if (!q || this.shuffling || from === to || !q.queue[from] || !q.queue[to]) return;
    if (this.#load.pending) {
      this.#load.cancel();
      this.loading = false;
      this.#refreshAfter = true;
    }
    this.#moves ??= { shown: q.queue.map((t) => t.uri), list: [] };
    this.#moves.list.push([from, to]);
    this.data = { ...q, queue: moveItem(q.queue, from, to) };
    if (!this.#sending) this.#send();
  }

  async #send(): Promise<void> {
    this.#sending = true;
    try {
      while (this.#moves) {
        const { shown, list } = this.#moves;
        this.#moves = null;
        await api.moveInQueue(shown, list);
      }
    } catch (e) {
      this.#moves = null;
      this.#refreshAfter = true;
      notify.error(e);
    }
    this.#sending = false;
    if (this.#refreshAfter) {
      this.#refreshAfter = false;
      this.refresh();
    }
  }

  async shuffle(): Promise<void> {
    if (this.shuffling || this.#sending) return;
    this.shuffling = true;
    try {
      const playing = this.data?.currently_playing?.uri;
      const songs = await api.shuffleQueue();
      this.#load.cancel();
      this.loading = false;
      if (songs?.length && this.data && this.data.currently_playing?.uri === playing) {
        this.data = { ...this.data, queue: songs };
        this.#read = { at: Date.now(), plays: playRequests.count, cut: songs.length >= FULL };
      } else {
        if (!songs) await new Promise((r) => setTimeout(r, SETTLE_MS));
        this.refresh();
      }
    } catch (e) {
      notify.error(e);
    } finally {
      this.shuffling = false;
    }
  }
}

export const queue = new QueueStore();
