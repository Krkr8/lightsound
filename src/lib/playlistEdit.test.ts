import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlaylistTrack } from "./ipc";
import { PlaylistEdit, moved, without } from "./playlistEdit";
import { SongList } from "./songList.svelte";

/** "a b c" → songs at 0, 1, 2; a dot is an entry that isn't shown. */
const songs = (names: string): PlaylistTrack[] =>
  names.split(" ").flatMap((n, position) => (n === "." ? [] : [{ uri: n, position } as PlaylistTrack]));
const shown = (list: PlaylistTrack[]) => list.map((t) => `${t.uri}${t.position}`).join(" ");

describe("places in the playlist", () => {
  it("removing takes every copy, and what follows moves up", () => {
    expect(shown(without(songs("a b . a c"), new Set(["a"])))).toBe("b0 c2");
  });
  it("moving counts the entries that aren't shown", () => {
    const down = moved(songs("a . b c d"), 0, 2);
    expect([down.from, down.to, shown(down.songs)]).toEqual([0, 3, "b1 c2 a3 d4"]);
    const up = moved(songs("a . b c d"), 3, 1);
    expect([up.from, up.to, shown(up.songs)]).toEqual([4, 2, "a0 d2 b3 c4"]);
  });
});

describe("PlaylistEdit", () => {
  let answers: ((snapshot: string | Error) => void)[];
  const ask = () => new Promise<string | null>((ok, fail) => answers.push((s) => (s instanceof Error ? fail(s) : ok(s))));
  const api = { removeFromPlaylist: vi.fn(ask), moveInPlaylist: vi.fn(ask) };
  const changed = vi.fn();
  const reload = vi.fn();
  let list: SongList<PlaylistTrack>;
  let edit: PlaylistEdit;
  const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

  beforeEach(() => {
    answers = [];
    vi.clearAllMocks();
    list = new SongList<PlaylistTrack>(async () => { throw new Error("not asked"); });
    list.show({ items: songs("a b c d"), total: 4, offset: 0, limit: 100, next: null });
    edit = new PlaylistEdit({ id: "pl", list, api, snapshot: () => "s1", changed, reload });
  });

  it("shows changes at once and sends them in order, each from the version before it", async () => {
    const first = edit.move(0, 1);
    const second = edit.remove(["c"]);
    expect(shown(list.items)).toBe("b0 a1 d2");
    expect(list.total).toBe(3);
    await settle();
    expect(api.moveInPlaylist.mock.calls).toEqual([["pl", 0, 1, "s1"]]);
    expect(api.removeFromPlaylist).not.toHaveBeenCalled();
    answers[0]("s2");
    await first;
    await settle();
    expect(api.removeFromPlaylist.mock.calls).toEqual([["pl", ["c"], "s2"]]);
    answers[1]("s3");
    await second;
    expect(changed.mock.calls).toEqual([["s3"]]);
  });

  it("after a failure it reads the list again and drops what was made on top of it", async () => {
    const first = edit.move(0, 1);
    const second = edit.move(1, 2);
    await settle();
    answers[0](new Error("no connection"));
    await expect(first).rejects.toThrow("no connection");
    await second;
    expect(api.moveInPlaylist).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(changed).not.toHaveBeenCalled();
  });
});
