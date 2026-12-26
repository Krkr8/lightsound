import { describe, expect, it, vi } from "vitest";
import type { Paging } from "./ipc";
import { KEEP_WHOLE, SongList, joinFront } from "./songList.svelte";

const pages = (count: number, size = 50) => (offset: number): Paging<number> => ({
  items: Array.from({ length: Math.max(0, Math.min(size, count - offset)) }, (_, i) => offset + i),
  total: count, offset, limit: size, next: offset + size < count ? "more" : null,
});
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("SongList", () => {
  it("loads page by page, one request at a time", async () => {
    const load = vi.fn(async (o: number) => pages(109)(o));
    const l = new SongList(load);
    await Promise.all([l.more(), l.more()]);
    expect(load).toHaveBeenCalledTimes(1);
    expect([l.items.length, l.total, l.complete, l.whole()]).toEqual([50, 109, false, null]);
    await l.all();
    expect(l.items).toEqual(upTo(109));
    expect([l.complete, l.loading]).toEqual([true, false]);
    expect(await l.more()).toBe(false);
    expect(load.mock.calls).toEqual([[0], [50], [100]]);
    expect(l.whole()).toMatchObject({ total: 109, next: null, offset: 0 });
  });

  it("keeps what is there when a page fails, and goes on from there", async () => {
    let down = true;
    const load = vi.fn(async (o: number) => { if (o === 50 && down) throw new Error("no connection"); return pages(109)(o); });
    const l = new SongList(load);
    await l.all();
    expect([l.items.length, l.error, l.loading, l.complete]).toEqual([50, "no connection", false, false]);
    expect(load).toHaveBeenCalledTimes(2); // it doesn't loop
    down = false;
    await l.all();
    expect([l.items.length, l.error]).toEqual([109, null]);
  });

  it("stops loading everything when nobody wants it any more", async () => {
    let wanted = true;
    const l = new SongList(async (o) => { if (o === 50) wanted = false; return pages(400)(o); });
    await l.all(() => wanted);
    expect(l.items).toHaveLength(100);
  });

  it("drops answers for a list that has started over", async () => {
    const answers: ((p: Paging<number>) => void)[] = [];
    const l = new SongList<number>(() => new Promise((r) => answers.push(r)));
    const old = l.more();
    l.again();
    const now = l.more();
    answers[1](pages(3)(0));
    await now;
    answers[0](pages(109)(0));
    expect(await old).toBe(false);
    expect([l.items, l.complete, l.loading]).toEqual([[0, 1, 2], true, false]);
  });

  it("later pages wait until the kept one is checked", async () => {
    const load = vi.fn(async (o: number) => pages(109)(o));
    const l = new SongList(load);
    l.show(pages(109)(0));
    let say!: () => void;
    l.hold(new Promise<void>((r) => { say = r; }).then(() => l.again()));
    const more = l.more();
    await Promise.resolve();
    expect(load).not.toHaveBeenCalled();
    expect(l.items).toHaveLength(50);
    say();
    expect(await more).toBe(true);
    expect(load.mock.calls).toEqual([[0]]);
  });

  it("comes back as it was", async () => {
    const load = vi.fn(async (o: number) => pages(109)(o));
    const l = new SongList(load);
    await l.more();
    await l.more();
    const again = new SongList(load);
    again.restore(l.snapshot());
    expect(again.items).toHaveLength(100);
    await again.more();
    expect(load.mock.calls.at(-1)).toEqual([100]);
  });

  it("goes on at the right place after songs were taken out", async () => {
    const load = vi.fn(async (o: number) => pages(109)(o));
    const l = new SongList(load);
    await l.more();
    const late = l.more();
    l.edit(l.items.filter((n) => n !== 3 && n !== 4));
    expect(await late).toBe(false);
    expect([l.items.length, l.total, l.loading]).toEqual([48, 107, false]);
    await l.more();
    expect(load.mock.calls.at(-1)).toEqual([48]);
  });

  it("a very long list is not kept whole", async () => {
    const l = new SongList(async (o) => pages(KEEP_WHOLE + 1, KEEP_WHOLE + 1)(o));
    await l.all();
    expect(l.whole()).toBeNull();
  });
});

describe("joinFront", () => {
  const key = (n: number) => String(n);
  /** Newest first: 200 is the newest song. */
  const old = Array.from({ length: 200 }, (_, i) => 200 - i);
  const first = (all: number[]): Paging<number> => ({ items: all.slice(0, 50), total: all.length, offset: 0, limit: 50, next: "more" });

  it("adds what is new to what was there", () => {
    const now = [202, 201, ...old];
    expect(joinFront(first(now), old, key)).toMatchObject({ items: now, total: 202, next: null });
  });
  it("also when a song near the top is gone", () => {
    const now = [201, ...old.filter((n) => n !== 190)];
    expect(joinFront(first(now), old, key).items).toEqual(now);
  });
  it("is only the page when something further down is gone, or nothing matches", () => {
    const now = first([201, ...old.filter((n) => n !== 20)]);
    expect(joinFront(now, old, key)).toBe(now);
    const other = first(old.map((n) => n + 1000));
    expect(joinFront(other, old, key)).toBe(other);
  });
});
