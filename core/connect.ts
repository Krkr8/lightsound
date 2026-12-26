/**
 * Spotify Connect's own queue command, for what the Web API can't do: put the upcoming songs in
 * another order without touching the one that plays. It is what Spotify's apps use, and unofficial.
 * It needs the optional metadata sign-in, like core/metadata/client.ts, and costs no Web API calls.
 *
 * A command needs a connection id, which Spotify hands out over a websocket. The socket opens for the
 * first change and closes again soon after the last one, so nothing runs while the queue is left alone.
 */
import { SPCLIENT } from "./metadata/client";
import { isSong as isSongUri } from "./shuffleQueue";

export const DEALER = "wss://dealer.spotify.com/";
/** The socket closes this long after the last change. Spotify drops silent ones at about a minute anyway. */
export const LINGER_MS = 25_000;
const TIMEOUT_MS = 6_000;

/** A song as Connect describes it; everything in it goes back unchanged. */
export interface ConnectSong { uri: string; uid?: string; provider?: string; metadata?: Record<string, string> }
interface Cluster {
  active_device_id?: string;
  player_state?: { next_tracks?: ConnectSong[]; prev_tracks?: ConnectSong[]; queue_revision?: string };
}

/** Moving the song at `from` to `to`, counted in songs as the queue shows them. */
export type Move = [from: number, to: number];

export class QueueChanged extends Error {
  constructor() {
    super("The queue just changed. Try again.");
  }
}
/** Connect can't be used now (refused, offline, nothing active): the caller may have another way. */
export class ConnectError extends Error {}

/** The slice of the browser's WebSocket used here; Node and WebView2 both have it. */
export interface SocketLike {
  onmessage: ((e: { data: unknown }) => void) | null;
  onerror: ((e: unknown) => void) | null;
  onclose: ((e: unknown) => void) | null;
  close(): void;
}
export interface ConnectOptions {
  /** Access token of the metadata sign-in; `force` asks for a refreshed one. */
  token(force?: boolean): Promise<string>;
  fetch?: typeof fetch;
  socket?: (url: string) => SocketLike;
}

const isSong = (t: ConnectSong) => isSongUri(t.uri);
/** Between the last song of a list and its next round. */
const isEnd = (t: ConnectSong) => t.uri === "spotify:delimiter";

/**
 * Applies moves to Connect's list. `shown` is the queue the moves were made in; if it no longer
 * matches, the songs under those numbers are other ones by now.
 */
export function moved(next: ConnectSong[], shown: string[], moves: Move[]): ConnectSong[] {
  const out = [...next];
  const songs = () => out.flatMap((t, i) => (isSong(t) ? [i] : []));
  const at = songs();
  const last = Math.max(...moves.flat());
  for (let i = 0; i <= last; i++) {
    const t = out[at[i]];
    if (!t || (t.uri !== shown[i] && t.metadata?.requested_uri !== shown[i])) throw new QueueChanged();
  }
  for (const [from, to] of moves) {
    const [song] = out.splice(songs()[from], 1);
    // Right after the song before it, so a song moved to the end of a list stays inside that list.
    out.splice(to === 0 ? songs()[0] ?? 0 : songs()[to - 1] + 1, 0, song);
  }
  return out;
}

/** The songs up to the end of the list, put in the order `mix` gives; what comes after stays. */
export function mixed(next: ConnectSong[], mix: <T>(list: T[]) => T[]): ConnectSong[] {
  const end = next.findIndex(isEnd);
  const until = end < 0 ? next.length : end;
  const songs = mix(next.slice(0, until).filter(isSong));
  let i = 0;
  return next.map((t, k) => (k < until && isSong(t) ? songs[i++] : t));
}

const hexId = () => Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => b.toString(16).padStart(2, "0")).join("");

export class ConnectClient {
  readonly #f: typeof fetch;
  readonly #socket: (url: string) => SocketLike;
  /** This controller's id; it can't play and isn't listed as a device. */
  readonly #me = hexId();
  #link: { id: Promise<string>; close(): void } | null = null;
  #linger: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly o: ConnectOptions) {
    this.#f = o.fetch ?? ((...a) => fetch(...a));
    this.#socket = o.socket ?? ((url) => new WebSocket(url) as unknown as SocketLike);
  }

  /** Changes the order of the upcoming songs; returns their URIs as they are now. */
  async reorder(change: (next: ConnectSong[]) => ConnectSong[]): Promise<string[]> {
    clearTimeout(this.#linger);
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          return await this.#reorder(change);
        } catch (e) {
          if (e instanceof QueueChanged) throw e;
          // A dropped socket, an expired token or a queue that moved on meanwhile: once more, afresh.
          this.close();
          if (attempt > 0) throw e instanceof ConnectError ? e : new ConnectError(e instanceof Error ? e.message : String(e));
        }
      }
    } finally {
      clearTimeout(this.#linger);
      this.#linger = setTimeout(() => this.close(), LINGER_MS);
      (this.#linger as { unref?: () => void }).unref?.();
    }
  }

  close(): void {
    clearTimeout(this.#linger);
    this.#link?.close();
    this.#link = null;
  }

  async #reorder(change: (next: ConnectSong[]) => ConnectSong[]): Promise<string[]> {
    const link = (this.#link ??= this.#open());
    const cluster = await this.#send<Cluster>(await link.id, "PUT", `/connect-state/v1/devices/hobs_${this.#me}`, {
      member_type: "CONNECT_STATE",
      device: { device_info: { capabilities: { can_be_player: false, hidden: true, needs_full_player_state: true } } },
    });
    const state = cluster?.player_state;
    if (!cluster?.active_device_id || !state?.next_tracks?.length) throw new ConnectError("Nothing is playing.");
    const next = change(state.next_tracks);
    await this.#send(await link.id, "POST", `/connect-state/v1/player/command/from/${this.#me}/to/${cluster.active_device_id}`, {
      command: {
        endpoint: "set_queue", next_tracks: next, prev_tracks: state.prev_tracks ?? [], queue_revision: state.queue_revision,
        logging_params: { command_id: hexId().slice(0, 32) },
      },
    });
    return next.filter(isSong).map((t) => t.uri);
  }

  async #send<T>(connection: string, method: string, path: string, body: unknown): Promise<T | null> {
    const res = await this.#f(`${SPCLIENT}${path}`, {
      method,
      headers: { Authorization: `Bearer ${await this.o.token(false)}`, "Content-Type": "application/json", "X-Spotify-Connection-Id": connection },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 401) await this.o.token(true);
    if (!res.ok) throw new ConnectError(`Spotify Connect returned ${res.status}`);
    return (await res.json().catch(() => null)) as T | null;
  }

  #open(): { id: Promise<string>; close(): void } {
    let socket: SocketLike | null = null;
    let closed = false;
    const link = {
      id: (async () => {
        const token = await this.o.token(false);
        if (closed) throw new ConnectError("Closed.");
        const s = (socket = this.#socket(`${DEALER}?access_token=${encodeURIComponent(token)}`));
        return new Promise<string>((resolve, reject) => {
          const timer = setTimeout(() => reject(new ConnectError("Spotify Connect didn't answer.")), TIMEOUT_MS);
          s.onmessage = (e) => {
            const id = connectionId(e.data);
            if (id) { clearTimeout(timer); s.onmessage = null; resolve(id); }
          };
          s.onerror = s.onclose = () => {
            clearTimeout(timer);
            if (this.#link === link) this.#link = null;
            reject(new ConnectError("Spotify Connect refused the connection."));
          };
        });
      })(),
      close: () => { closed = true; socket?.close(); },
    };
    link.id.catch(() => {});
    return link;
  }
}

function connectionId(data: unknown): string | null {
  try {
    const id = (JSON.parse(String(data)) as { headers?: Record<string, unknown> }).headers?.["Spotify-Connection-Id"];
    return typeof id === "string" ? id : null;
  } catch {
    return null;
  }
}
