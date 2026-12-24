import { afterEach, describe, expect, it, vi } from "vitest";
import { ConnectClient, ConnectError, LINGER_MS, QueueChanged, mixed, moved, type ConnectSong, type SocketLike } from "./connect";

const uri = (n: string | number) => `spotify:track:${n}`;
const list = (s: string): ConnectSong[] => [...s].map((c) => (c === "|" ? { uri: "spotify:delimiter" } : { uri: uri(c), uid: c }));
const text = (l: { uri: string }[]) => l.map((t) => (t.uri === "spotify:delimiter" ? "|" : t.uri.split(":")[2])).join("");
const shown = (s: string) => list(s).filter((t) => t.uri !== "spotify:delimiter").map((t) => t.uri);

describe("moved", () => {
  it("moves a song down, up, to the front and to the end", () => {
    expect(text(moved(list("abcde"), shown("abcde"), [[0, 2]]))).toBe("bcade");
    expect(text(moved(list("abcde"), shown("abcde"), [[3, 1]]))).toBe("adbce");
    expect(text(moved(list("abcde"), shown("abcde"), [[4, 0]]))).toBe("eabcd");
    expect(text(moved(list("abcde"), shown("abcde"), [[0, 4]]))).toBe("bcdea");
  });
  it("applies several moves one after another", () => {
    expect(text(moved(list("abcd"), shown("abcd"), [[0, 3], [0, 1]]))).toBe("cbda");
  });
  it("agrees with a plain list for every move", () => {
    for (let from = 0; from < 5; from++) for (let to = 0; to < 5; to++) {
      const want = [..."abcde"];
      want.splice(to, 0, ...want.splice(from, 1));
      expect(text(moved(list("abcde"), shown("abcde"), [[from, to]]))).toBe(want.join(""));
    }
  });
  it("keeps a song moved to the end of the list inside it", () => {
    expect(text(moved(list("abc|abc"), shown("abc|abc"), [[0, 2]]))).toBe("bca|abc");
  });
  it("keeps everything Connect said about a song", () => {
    const next = [{ uri: uri(1), uid: "q0", provider: "queue", metadata: { is_queued: "true" } }, { uri: uri(2), uid: "x" }];
    expect(moved(next, [uri(1), uri(2)], [[0, 1]])).toEqual([next[1], next[0]]);
  });
  it("accepts a song Spotify swapped for another version of itself", () => {
    const next = [{ uri: uri("new"), metadata: { requested_uri: uri("a") } }, { uri: uri("b") }];
    expect(moved(next, [uri("a"), uri("b")], [[0, 1]])[1].uri).toBe(uri("new"));
  });
  it("refuses when the queue is not the one that was shown", () => {
    expect(() => moved(list("bcd"), shown("abcd"), [[0, 2]])).toThrow(QueueChanged);
    expect(() => moved(list("ab"), shown("abcd"), [[0, 3]])).toThrow(QueueChanged);
  });
});

describe("mixed", () => {
  it("orders the songs up to the end of the list only", () => {
    expect(text(mixed(list("abc|abc"), (l) => [...l].reverse()))).toBe("cba|abc");
    expect(text(mixed(list("abc"), (l) => [...l].reverse()))).toBe("cba");
  });
});

function client(answers: (path: string, n: number) => Response | Promise<Response>) {
  const sockets: (SocketLike & { closed: boolean; url: string })[] = [];
  const sent: { path: string; body: any; headers: Record<string, string> }[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  const token = vi.fn(async (force?: boolean) => (force ? "fresh" : "tok"));
  const c = new ConnectClient({
    token,
    socket: (url) => {
      const s = { onmessage: null, onerror: null, onclose: null, closed: false, url, close() { this.closed = true; } } as SocketLike & { closed: boolean; url: string };
      sockets.push(s);
      setTimeout(() => s.onmessage?.({ data: JSON.stringify({ headers: { "Spotify-Connection-Id": `conn${sockets.length}` } }) }), 0);
      return s;
    },
    fetch: (async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      sent.push({ path, body: JSON.parse(init.body as string), headers: init.headers as Record<string, string> });
      return answers(path, sent.length);
    }) as typeof fetch,
  });
  return { c, sockets, sent, token };
}
const cluster = (s: string) => new Response(JSON.stringify({ active_device_id: "dev", player_state: { next_tracks: list(s), queue_revision: "7" } }));
const reverse = (l: ConnectSong[]) => [...l].reverse();

describe("ConnectClient", () => {
  afterEach(() => vi.useRealTimers());

  it("reads the queue, sends it back in the new order and returns that", async () => {
    const { c, sent } = client((p) => (p.includes("/devices/") ? cluster("abc") : new Response("{}")));
    expect(await c.reorder(reverse)).toEqual(shown("cba"));
    expect(sent[1].path).toMatch(/^\/connect-state\/v1\/player\/command\/from\/[0-9a-f]{40}\/to\/dev$/);
    expect(sent[1].body.command).toMatchObject({ endpoint: "set_queue", queue_revision: "7", next_tracks: list("cba") });
    expect(sent[1].headers["X-Spotify-Connection-Id"]).toBe("conn1");
  });
  it("uses one socket for changes close together and closes it afterwards", async () => {
    const { c, sockets } = client((p) => (p.includes("/devices/") ? cluster("abc") : new Response("{}")));
    await c.reorder(reverse);
    vi.useFakeTimers();
    await c.reorder(reverse);
    expect(sockets).toHaveLength(1);
    expect(sockets[0].closed).toBe(false);
    vi.advanceTimersByTime(LINGER_MS);
    expect(sockets[0].closed).toBe(true);
  });
  it("tries once more on a new connection, with a fresh token after a 401", async () => {
    const { c, sockets, token } = client((p, n) => (n === 1 ? new Response("", { status: 401 }) : p.includes("/devices/") ? cluster("abc") : new Response("{}")));
    await c.reorder(reverse);
    expect(sockets).toHaveLength(2);
    expect(token).toHaveBeenCalledWith(true);
  });
  it("gives up after the second failure", async () => {
    const { c, sent } = client(() => new Response("", { status: 403 }));
    await expect(c.reorder(reverse)).rejects.toBeInstanceOf(ConnectError);
    expect(sent).toHaveLength(2);
    c.close();
  });
  it("doesn't retry a change that no longer fits", async () => {
    const { c, sent } = client(() => cluster("bcd"));
    await expect(c.reorder((l) => moved(l, shown("abcd"), [[0, 1]]))).rejects.toBeInstanceOf(QueueChanged);
    expect(sent).toHaveLength(1);
    c.close();
  });
});
