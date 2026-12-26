// Pages know whether they are what plays.
import { afterEach, describe, expect, test } from "vitest";
import { Page } from "./browser";

let p: Page;
afterEach(async () => {
  expect(p.errors).toEqual([]);
  await p.close();
});

describe("what is playing", () => {
  test("only the page the music comes from shows Pause", async () => {
    p = await Page.open();
    await p.go({ name: "playlist", id: "pl1" });
    await p.click(["main .action-bar button", "Play Focus, no vocals"]);
    await p.see(["main .action-bar button", "Pause"]);
    // The song's album holds the same song, but it isn't what plays.
    const album = await p.eval(() => document.querySelector<HTMLElement>("main [role=row].current .muted .link")!.textContent!);
    await p.click(["main .current .muted .link", album]);
    await p.see(["main .action-bar button", `Play ${album}`]);
    await p.see(["aside .from, .list .from", "Focus, no vocals"]);
    expect(await p.count("[aria-label='Playing']")).toBe(1);
  });

  test("Liked Songs plays as a whole, pauses and goes on", async () => {
    p = await Page.open();
    await p.go({ name: "liked" });
    await p.click(["main .action-bar button", "Play Liked Songs"]);
    await p.click(["main .action-bar button", "Pause"]);
    await p.click(["main .action-bar button", "Play Liked Songs"]);
    await p.see(["main .action-bar button", "Pause"]);
    expect((await p.calls("play_liked")).map((c) => c.args.userId)).toEqual(["me"]);
    expect(await p.calls("toggle_play")).toHaveLength(2);
  });

  test("the queue says where the songs come from", async () => {
    p = await Page.open();
    await p.go({ name: "playlist", id: "pl0" });
    await p.click(["main .action-bar button", "Play Night drive"]);
    await p.click(["footer button, .player button", "Queue"]);
    await p.see(["h2", "Next from: Night drive"]);
  });
});
