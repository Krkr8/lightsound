// Full screen, podcast episodes, and what is remembered between two starts.
import { afterEach, expect, test } from "vitest";
import { Page, ROW } from "./browser";

let p: Page;
afterEach(async () => {
  expect(p.errors).toEqual([]);
  await p.close();
});
const FULL = "[aria-label='Full screen']";

test("full screen has lyrics, like and volume", async () => {
  p = await Page.open();
  await p.see("footer .title");
  await p.click("[aria-label='Enter Full screen']");
  await p.see(`${FULL} [aria-label='Mute']`);
  expect(await p.count(`${FULL} .line`)).toBe(0);
  await p.click(`${FULL} [aria-label='Lyrics']`);
  await p.see([`${FULL} .line`, "Morning light on the window"]);
  await p.see(`${FULL} .line.current`);
  await p.click(`${FULL} .like`);
  await p.see([".toast", "Liked Songs"]);
  expect(await p.calls("remove_from_library")).toHaveLength(1);
  await p.press("Escape");
  await p.gone(FULL);
  // The lyrics are there again next time.
  await p.reload();
  await p.click("[aria-label='Enter Full screen']");
  await p.see(`${FULL} .line`);
});

test("a podcast episode shows its podcast and has no lyrics", async () => {
  p = await Page.open("episode");
  await p.see(["footer .title", "Tape loops and other repairs"]);
  await p.see(["footer .artists", "The Quiet Room"]);
  expect(await p.count("footer .artists button, footer .title button")).toBe(0);
  await p.see("footer [aria-label='Save to your episodes']");
  await p.click("footer [aria-label='Lyrics']");
  await p.see([".lyrics h2", "Podcasts don't have lyrics"]);
  expect(await p.calls("lyrics")).toEqual([]);
  await p.go({ name: "playlist", id: "pl7" });
  await p.press("End");
  await p.see(ROW);
  await p.eval(() => { const m = document.querySelector("main [role=grid]")!.closest<HTMLElement>("[class*=page], main > *")!; m.scrollTop = m.scrollHeight; });
  await p.see([`${ROW}.current`, "Tape loops and other repairs"]);
});

test("the queue panel and compact lists stay chosen", async () => {
  p = await Page.open();
  await p.go({ name: "playlist", id: "pl0" });
  await p.click("main [aria-haspopup='menu'].sort, main .sort");
  await p.click(["[role=menuitemradio], [role=menuitem]", "Compact"]);
  await p.see("main .table.compact");
  await p.click("footer [aria-label='Queue']");
  await p.see(["aside h2", "Now playing"]);
  await p.reload();
  await p.see(["aside [role=tab]", "Queue"]);
  await p.go({ name: "liked" });
  await p.see("main .table.compact");
});

test("settings: start with the computer, no keyring, and a report", async () => {
  p = await Page.open("noKeyring");
  await p.go({ name: "settings" });
  await p.see([".notice", "Your sign-in can't be saved."]);
  await p.click("[aria-labelledby='autostart-label']");
  await p.see("[aria-labelledby='autostart-label'][aria-checked='true']");
  await p.eval(() => { navigator.clipboard.writeText = async (t: string) => { document.title = t; }; });
  await p.click(["main button", "Copy details"]);
  await p.see(["main .desc", "Copied. Paste it into your report."]);
  expect(await p.eval(() => document.title)).toContain("No errors since the start.");
});
