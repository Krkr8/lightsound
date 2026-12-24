import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ api: { queue: vi.fn(), moveInQueue: vi.fn(), shuffleQueue: vi.fn() }, playRequests: { count: 0 }, error: vi.fn() }));
vi.mock("./ipc", () => ({ api: mocks.api, playRequests: mocks.playRequests }));
vi.mock("./notify.svelte", () => ({ notify: { error: mocks.error } }));
import { QUEUE_FRESH_MS, QueueStore } from "./queue.svelte";

const { api, playRequests, error } = mocks;
const songs = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ uri: String(from + i) }));
/** Spotify's answer while song `n` of an endless list plays. */
const at = (n: number, length = 20) => ({ currently_playing: { uri: String(n) }, queue: songs(n + 1, length) });
const order = (s: QueueStore) => s.data!.queue.map((t) => t.uri).join(" ");
const settle = () => vi.advanceTimersByTimeAsync(0);
function gate() {
  let open!: (e?: unknown) => void;
  const p = new Promise<void>((ok, fail) => { open = (e) => (e ? fail(e) : ok()); });
  return { p, open };
}
async function opened(answer: unknown = at(0)) {
  const s = new QueueStore();
  api.queue.mockResolvedValueOnce(answer);
  s.show("0");
  await settle();
  return s;
}

beforeEach(() => {
  vi.useFakeTimers();
  playRequests.count = 0;
  for (const f of [...Object.values(api), error]) f.mockReset();
  api.moveInQueue.mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

describe("following the music", () => {
  test("asks once when the panel and its view open together", async () => {
    const s = new QueueStore();
    api.queue.mockResolvedValue(at(0));
    s.show("0");
    s.show("0");
    await settle();
    s.show("0");
    expect(api.queue).toHaveBeenCalledTimes(1);
  });
  test("the next song only shifts the list, until few are left", async () => {
    const s = await opened();
    for (let n = 1; n <= 11; n++) s.show(String(n));
    expect(s.data!.currently_playing!.uri).toBe("11");
    expect(s.data!.queue).toHaveLength(9);
    expect(api.queue).toHaveBeenCalledTimes(1);
    api.queue.mockResolvedValueOnce(at(12));
    s.show("12");
    await settle();
    expect(api.queue).toHaveBeenCalledTimes(2);
    expect(s.data!.queue).toHaveLength(20);
  });
  test("a short queue is all there is: it is not asked for again until it is empty", async () => {
    const s = await opened(at(0, 3));
    s.show("1");
    s.show("2");
    expect(api.queue).toHaveBeenCalledTimes(1);
    api.queue.mockResolvedValueOnce(at(3, 0));
    s.show("3");
    expect(api.queue).toHaveBeenCalledTimes(2);
  });
  test("asks when another song plays, something was started here, or it has been a while", async () => {
    const s = await opened();
    api.queue.mockResolvedValue(at(7));
    s.show("7");
    await settle();
    expect(api.queue).toHaveBeenCalledTimes(2);
    playRequests.count++;
    api.queue.mockResolvedValue(at(8));
    s.show("8");
    await settle();
    expect(api.queue).toHaveBeenCalledTimes(3);
    vi.setSystemTime(Date.now() + QUEUE_FRESH_MS);
    s.show("9");
    expect(api.queue).toHaveBeenCalledTimes(4);
  });
  test("asks once more when Spotify still told the queue from before a play request", async () => {
    const s = await opened();
    playRequests.count++;
    api.queue.mockResolvedValue(at(0));
    s.show("50");
    await settle();
    api.queue.mockResolvedValue(at(50));
    await vi.advanceTimersByTimeAsync(1000);
    expect(order(s)).toMatch(/^51 52/);
    const asked = api.queue.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(api.queue).toHaveBeenCalledTimes(asked);
  });
});

describe("moving songs", () => {
  test("shows the move at once and sends it", async () => {
    const s = await opened(at(0, 5));
    s.move(4, 0);
    expect(order(s)).toBe("5 1 2 3 4");
    expect(api.moveInQueue).toHaveBeenCalledWith(["1", "2", "3", "4", "5"], [[4, 0]]);
    await settle();
    expect(api.queue).toHaveBeenCalledTimes(1);
  });
  test("moves made while one is being sent go out together, from the order they were made in", async () => {
    const s = await opened(at(0, 5));
    const first = gate();
    api.moveInQueue.mockReturnValueOnce(first.p);
    s.move(4, 0);
    s.move(0, 1);
    s.move(3, 2);
    expect(api.moveInQueue).toHaveBeenCalledTimes(1);
    first.open();
    await settle();
    expect(api.moveInQueue.mock.calls[1]).toEqual([["5", "1", "2", "3", "4"], [[0, 1], [3, 2]]]);
    expect(order(s)).toBe("1 5 3 2 4");
  });
  test("a song that starts meanwhile is taken off the waiting moves", async () => {
    const s = await opened(at(0, 5));
    const first = gate();
    api.moveInQueue.mockReturnValueOnce(first.p);
    s.move(3, 4);
    s.move(2, 1);
    s.show("1");
    s.move(0, 1);
    first.open();
    await settle();
    expect(api.moveInQueue.mock.calls[1]).toEqual([["2", "3", "5", "4"], [[1, 0], [0, 1]]]);
    expect(order(s)).toBe("2 3 5 4");
  });
  test("when it can't be done, says so and shows Spotify's order again", async () => {
    const s = await opened(at(0, 5));
    api.moveInQueue.mockRejectedValueOnce("The queue just changed. Try again.");
    api.queue.mockResolvedValueOnce(at(0, 5));
    s.move(4, 0);
    await settle();
    expect(error).toHaveBeenCalledWith("The queue just changed. Try again.");
    expect(order(s)).toBe("1 2 3 4 5");
  });
  test("a queue read before the move can't put the old order back", async () => {
    const s = await opened(at(0, 5));
    let answer!: (q: unknown) => void;
    api.queue.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    s.refresh();
    s.move(4, 0);
    answer(at(0, 5));
    api.queue.mockResolvedValueOnce({ ...at(0), queue: [{ uri: "5" }, ...songs(1, 4), { uri: "added" }] });
    await settle();
    expect(order(s)).toBe("5 1 2 3 4 added");
    expect(s.loading).toBe(false);
  });
});

describe("shuffling", () => {
  test("shows the order it gets back without asking again", async () => {
    const s = await opened(at(0, 3));
    api.shuffleQueue.mockResolvedValueOnce([{ uri: "3" }, { uri: "1" }, { uri: "2" }]);
    await s.shuffle();
    expect(order(s)).toBe("3 1 2");
    expect(api.queue).toHaveBeenCalledTimes(1);
  });
  test("reads the queue when it doesn't", async () => {
    const s = await opened(at(0, 3));
    api.shuffleQueue.mockResolvedValueOnce(null);
    api.queue.mockResolvedValueOnce({ ...at(0), queue: [{ uri: "2" }] });
    const done = s.shuffle();
    await vi.advanceTimersByTimeAsync(1000);
    await done;
    expect(order(s)).toBe("2");
  });
});
