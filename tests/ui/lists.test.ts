// Searching and sorting lists that are longer than one page.
import { afterEach, describe, expect, test } from "vitest";
import { Page, ROW, likedAsked, sortBy } from "./browser";

let p: Page;
afterEach(async () => {
  expect(p.errors).toEqual([]);
  await p.close();
});

const NAME = `${ROW} .name`;

describe("the whole list", () => {
  test("a search in Liked Songs finds a song that wasn't loaded yet", async () => {
    p = await Page.open("liked=240");
    await p.go({ name: "liked" });
    await p.see(ROW);
    expect(await likedAsked(p)).toEqual([0]);
    await p.click(["main button", "Search in Liked Songs"]);
    await p.type("small hours");
    await p.until(() => !/Searched/.test(document.querySelector("main")!.textContent!), "the search to end");
    expect(await likedAsked(p)).toEqual([0, 50, 100, 150, 200]);
    const found = await p.texts(NAME);
    expect(found.length).toBeGreaterThan(1);
    expect(new Set(found)).toEqual(new Set(["Small Hours"]));
    await p.type("zzz");
    await p.see(["main [role=status]", 'No songs match "small hourszzz".']);
  });

  test("sorted, it plays in the order shown", async () => {
    p = await Page.open("liked=240");
    await p.go({ name: "liked" });
    await p.see(ROW);
    await sortBy(p, "Title");
    await p.until(() => !/Loaded \d+ of/.test(document.querySelector("main")!.textContent!), "every page");
    const names = await p.texts(NAME);
    expect(names.slice(0, 5)).toEqual([...names.slice(0, 5)].sort((a, b) => a.localeCompare(b)));
    await p.click(`${ROW}[aria-rowindex='4']`, { double: true });
    await p.until(() => (window as never as { previewCalls: { cmd: string }[] }).previewCalls.some((c) => c.cmd === "play_tracks"), "it to play");
    const [{ args }] = await p.calls("play_tracks");
    expect((args.uris as string[]).length).toBe(240);
    expect(args.startUri).toBe((args.uris as string[])[2]);
    expect(args.from).toBe("spotify:collection:tracks");
  });

  test("when a page fails, it says so and goes on from there", async () => {
    p = await Page.open("liked=240&pageFails=100");
    await p.go({ name: "liked" });
    await p.see(ROW);
    await sortBy(p, "Title");
    await p.see(["main [role=status]", "Sorted only 100 of 240 songs."]);
    expect(await likedAsked(p)).toEqual([0, 50, 100]);
    await p.click(["main button", "Try again"]);
    await p.gone("main [role=status]");
    expect(await likedAsked(p)).toEqual([0, 50, 100, 100, 150, 200]);
  });

  test("entries Spotify knows nothing about are counted, not hidden without a word", async () => {
    p = await Page.open("gone");
    await p.go({ name: "playlist", id: "pl0" });
    await p.see(["main .note", "1 entry of this playlist can't be shown. Spotify sends no details about it."]);
    expect(await p.count(ROW)).toBe(13);
  });
});
