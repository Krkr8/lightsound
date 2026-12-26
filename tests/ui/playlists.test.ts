// Changing playlists: details, songs, order.
import { afterEach, describe, expect, test } from "vitest";
import { Page, ROW } from "./browser";

let p: Page;
afterEach(async () => {
  expect(p.errors).toEqual([]);
  await p.close();
});

const NAMES = `${ROW} .name`;
const open = async (id: string, query = "") => {
  p = await Page.open(query);
  await p.go({ name: "playlist", id });
  await p.see(ROW);
};
const menu = (label: string) => p.click(["[role=menuitem]", label]);
const toast = (text: string) => p.see([".toast", text]);
const row = (n: number) => `${ROW}[aria-rowindex='${n + 1}']`;

describe("an own playlist", () => {
  test("its name and description can be edited", async () => {
    await open("pl0");
    await p.click(["main h1 button", "Night drive"]);
    await p.press("a", { ctrl: true });
    await p.type("Late roads");
    await p.click("#pl-desc");
    await p.press("a", { ctrl: true });
    await p.type("Slow & quiet");
    await p.click(["dialog button", "Save"]);
    await p.gone("dialog");
    await p.see(["main h1", "Late roads"]);
    expect(await p.text("main .desc")).toBe("Slow & quiet");
    await p.see([".list .name", "Late roads"]);
    expect((await p.calls("edit_playlist"))[0].args).toEqual({ id: "pl0", name: "Late roads", description: "Slow & quiet" });
  });

  test("Delete asks first, and leaves the page", async () => {
    await open("pl0");
    await p.click(["main .act", "More options for Night drive"]);
    await menu("Delete");
    await p.see(["dialog h2", "Delete Night drive?"]);
    await p.press("Escape");
    await p.gone("dialog");
    expect(await p.calls("remove_from_library")).toEqual([]);
    await p.click(["main .act", "More options for Night drive"]);
    await menu("Delete");
    await p.click(["dialog button", "Delete"]);
    await toast("Deleted Night drive");
    await p.see("main section.quick");
    expect(await p.count([".list .name", "Night drive"])).toBe(0);
  });

  test("a song that is in it twice goes completely, and the menu says so", async () => {
    await open("pl0", "copies");
    const before = await p.texts(NAMES);
    await p.click(row(1), { right: true });
    await menu("Remove from this playlist (all 2 copies)");
    await toast("Removed 2 songs from Night drive");
    expect(await p.texts(NAMES)).toEqual(before.filter((n) => n !== before[0]));
    // Nothing had to be loaded again.
    expect(await p.calls("playlist_tracks")).toHaveLength(1);
  });

  test("a song that couldn't be removed comes back", async () => {
    await open("pl0", "editFails");
    const before = await p.texts(NAMES);
    await p.click(row(2), { right: true });
    await menu("Remove from this playlist");
    await toast("Couldn't reach Spotify");
    await p.until((n) => document.querySelectorAll("main [role=row]:not(.head)").length === n, "the songs", before.length);
    expect(await p.texts(NAMES)).toEqual(before);
  });

  test("songs are dragged into another place, or moved with Alt and the arrow keys", async () => {
    await open("pl0");
    const [a, b, c, d] = await p.texts(NAMES);
    await p.drag(row(1), 2 * 56 + 10);
    await p.until((x) => document.querySelectorAll("main .row:not(.head) .name")[2].textContent === x, "the first song in third place", a);
    expect((await p.texts(NAMES)).slice(0, 4)).toEqual([b, c, a, d]);
    await p.press("ArrowUp", { alt: true });
    await p.until((x) => document.querySelectorAll("main .row:not(.head) .name")[1].textContent === x, "it in second place", a);
    await p.see([".sr[role=status]", `${a}, position 2 of 14`]);
    await p.until(() => document.activeElement!.getAttribute("aria-rowindex") === "3", "the focus on it");
    await p.until(() => (window as never as { previewCalls: { cmd: string }[] }).previewCalls.filter((x) => x.cmd === "move_in_playlist").length === 2, "both moves");
    const moves = (await p.calls("move_in_playlist")).map((x) => x.args);
    expect(moves.map((m) => [m.from, m.to])).toEqual([[0, 2], [2, 1]]);
    expect(moves[1].snapshotId).not.toBe(moves[0].snapshotId);
  });

  test("sorted, or someone else's, it can't be reordered", async () => {
    await open("pl5");
    const before = await p.texts(NAMES);
    await p.drag(row(1), 2 * 56 + 10);
    expect(await p.texts(NAMES)).toEqual(before);
    await p.click(row(1), { right: true });
    await p.see(["[role=menuitem]", "Copy link"]);
    expect(await p.count(["[role=menuitem]", "Remove from this playlist"])).toBe(0);
  });
});

test("someone else's playlist is removed from the library and saved again", async () => {
  await open("pl5");
  await p.click(["main .act", "Remove from Your Library"]);
  await toast("Removed from Your Library");
  expect(await p.count([".list .name", "Old favourites"])).toBe(0);
  await p.click(["main .act", "Save to Your Library"]);
  await p.see([".list .name", "Old favourites"]);
});

describe("adding songs", () => {
  test("a playlist that has the song says so, and asks before adding it again", async () => {
    await open("pl1", "saved=1");
    await p.click(row(1), { right: true });
    await menu("Add to playlist…");
    await p.see([".pop .item", "Already added"]);
    await p.click([".pop .item", "Focus, no vocals"]);
    await p.see(["dialog p", "This song is already in Focus, no vocals."]);
    await p.click(["dialog button", "Cancel"]);
    expect(await p.calls("add_to_playlist")).toEqual([]);
    await p.click(row(1), { right: true });
    await menu("Add to playlist…");
    await p.click([".pop .item", "Gym"]);
    await toast("Added to Gym");
  });

  test("several songs at once", async () => {
    await open("pl1");
    await p.click(row(2));
    await p.click(row(4), { shift: true });
    await p.click(row(6), { ctrl: true });
    expect(await p.count(`${ROW}[aria-selected=true]`)).toBe(4);
    await p.click(row(4), { right: true });
    await menu("Add 4 songs to queue");
    await toast("Added 4 songs to queue");
    expect(await p.calls("add_to_queue")).toHaveLength(4);
    await p.click(row(4), { right: true });
    await menu("Remove 4 songs from this playlist");
    await toast("Removed 4 songs from Focus, no vocals");
    expect(await p.count(ROW)).toBe(13);
    await p.click(row(1));
    await p.press("a", { ctrl: true });
    expect(await p.count(`${ROW}[aria-selected=true]`)).toBe(13);
    await p.press("Escape");
    expect(await p.count(`${ROW}[aria-selected=true]`)).toBe(0);
  });
});
