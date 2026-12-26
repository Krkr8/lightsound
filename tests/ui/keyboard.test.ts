// Lists without a mouse.
import { afterEach, describe, expect, test } from "vitest";
import { Page, ROW, sortBy } from "./browser";

let p: Page;
afterEach(async () => {
  expect(p.errors).toEqual([]);
  await p.close();
});

describe("the keyboard", () => {
  const focused = () => p.eval(() => {
    const e = document.activeElement!;
    return e.getAttribute("role") === "row" ? `row ${e.getAttribute("aria-rowindex")}` : e.getAttribute("aria-label") ?? e.textContent;
  });

  test("a list is one stop, with the buttons of one song", async () => {
    p = await Page.open();
    await p.go({ name: "playlist", id: "pl1" });
    await p.see(ROW);
    expect(await p.count(ROW)).toBe(17);
    expect(await p.count("main [role=grid] [tabindex='0']")).toBeLessThanOrEqual(8);
    await p.eval(() => document.querySelector<HTMLElement>("main .sort")!.focus());
    await p.press("Tab");
    expect(await focused()).toBe("row 2");
    await p.press("ArrowDown");
    await p.press("ArrowDown");
    expect(await focused()).toBe("row 4");
    await p.press("Enter");
    await p.until(() => document.querySelector("[aria-rowindex='4'].current"), "it to play");
    for (let i = 0; i < 7 && !/^More options/.test((await focused()) ?? ""); i++) await p.press("Tab");
    await p.press("ArrowDown");
    expect(await focused()).toBe("row 5");
    await p.press("ArrowUp", { ctrl: true }); // the volume, not the list
    expect(await focused()).toBe("row 5");
  });

  test("it reaches songs that aren't drawn yet, clear of the bars above", async () => {
    p = await Page.open("liked=120");
    await p.go({ name: "liked" });
    await p.see(ROW);
    await sortBy(p, "Title");
    await p.until(() => document.querySelector("main [role=grid]")!.getAttribute("aria-rowcount") === "121", "all songs");
    await p.eval(() => document.querySelector<HTMLElement>("main .row[tabindex='0']")!.focus());
    await p.press("End");
    await p.until(() => document.activeElement!.getAttribute("aria-rowindex") === "121", "the last song");
    await p.press("PageUp");
    await p.press("ArrowUp");
    const clear = await p.eval(() => {
      const row = document.activeElement!.getBoundingClientRect();
      const head = document.querySelector("main .row.head")!.getBoundingClientRect();
      return Math.round(row.top) >= Math.round(head.bottom) && row.bottom <= innerHeight;
    });
    expect(clear).toBe(true);
    await p.press("Home");
    await p.until(() => document.activeElement!.getAttribute("aria-rowindex") === "2", "the first song");
  });

  test("search results: the artist of a song is its own button", async () => {
    p = await Page.open();
    await p.go({ name: "search", q: "harbor" });
    await p.see("main .rows [role=listitem]");
    expect(await p.count("main button button")).toBe(0);
    await p.click("main .rows [role=listitem] .sub .link");
    await p.see("main .follow");
    await p.press("ArrowLeft", { alt: true });
    // A click anywhere on the row still plays the song.
    await p.click("main .rows [role=listitem] .pill");
    await p.until(() => (window as never as { previewCalls: { cmd: string }[] }).previewCalls.some((c) => c.cmd === "play_context"), "it to play");
  });
});
