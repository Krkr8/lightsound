// Back finds the page as it was.
import { afterEach, describe, expect, test } from "vitest";
import { Page, ROW, likedAsked } from "./browser";

let p: Page;
afterEach(async () => {
  expect(p.errors).toEqual([]);
  await p.close();
});

const scrollTop = () => p.eval(() => document.querySelector("main .page")!.scrollTop);
const scrollTo = (y: number) => p.eval((top) => { document.querySelector("main .page")!.scrollTop = top; }, y);

describe("Back", () => {
  test("returns to the same place in Liked Songs without asking again", async () => {
    p = await Page.open("liked=240");
    await p.go({ name: "liked" });
    await p.see(ROW);
    await scrollTo(2600);
    // Until its answer is in the list, the page is too short to scroll further.
    await p.until(() => document.querySelector("main [aria-rowcount='101']"), "the next page");
    await scrollTo(4200);
    await p.until(() => document.querySelector("[aria-rowindex='80']"), "row 80");
    const asked = await likedAsked(p);
    await p.go({ name: "artist", id: "ar0" });
    await p.see("main .follow");
    await p.press("ArrowLeft", { alt: true });
    await p.see("main .hero .liked");
    await p.until(() => document.querySelector("main .page")!.scrollTop === 4200, "the same place");
    expect(await likedAsked(p)).toEqual(asked);
    // Opened anew, it starts at the top.
    await p.go({ name: "home" });
    await p.go({ name: "liked" });
    await p.see(ROW);
    expect(await scrollTop()).toBe(0);
  });

  test("shows the same search results, on the same tab", async () => {
    p = await Page.open();
    await p.go({ name: "search", q: "low" });
    await p.see("main [role=listitem]");
    await p.click(["main .tabs button", "Songs"]);
    await p.click(["main .muted .link", "Low Tide Radio"]);
    await p.see("main .hero");
    await p.press("ArrowLeft", { alt: true });
    await p.see(ROW);
    expect(await p.calls("search")).toHaveLength(1);
  });
});
