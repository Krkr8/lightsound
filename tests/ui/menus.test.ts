// Menus of albums, artists and playlists, and Spotify links.
import { afterEach, expect, test } from "vitest";
import { Page, ROW } from "./browser";

let p: Page;
afterEach(async () => {
  expect(p.errors).toEqual([]);
  await p.close();
});
const items = () => p.texts("[role=menuitem]");
const ID = "4uLU6hMCjMI75M1A2tKUQC";

test("cards and library rows have a menu", async () => {
  p = await Page.open();
  await p.see("main .card");
  await p.click(["main .card", "Low Tide Radio"], { right: true });
  await p.see("[role=menuitem]");
  expect(await items()).toEqual(["Play", "Add to queue", "Go to artist", "Remove from Your Library", "Copy link"]);
  await p.press("Escape");
  await p.click([".list .row", "Night drive"], { right: true });
  await p.see(["[role=menuitem]", "Delete"]);
  expect(await items()).toEqual(["Play", "Add to queue", "Edit details", "Delete", "Copy link"]);
  await p.press("Escape");
  await p.click([".list .name", "Marlow Fen"], { right: true });
  await p.click(["[role=menuitem]", "Unfollow"]);
  await p.see([".toast", "Unfollowed Marlow Fen"]);
  await p.gone([".list .name", "Marlow Fen"]);
});

test("a whole album goes to the queue", async () => {
  p = await Page.open();
  await p.go({ name: "album", id: "al1" });
  await p.click(["main .act", "More options for Gull Static"]);
  await p.click(["[role=menuitem]", "Add to queue"]);
  await p.see([".toast", "Added 5 songs to queue"]);
});

test("a pasted link opens what it points to", async () => {
  p = await Page.open();
  await p.click("header input");
  await p.type(`https://open.spotify.com/artist/${ID}?si=x`);
  await p.see("main .follow");
  await p.click("header input");
  await p.press("a", { ctrl: true });
  await p.type(`https://open.spotify.com/intl-de/track/${ID}`);
  // The song is picked in its album.
  await p.see(`${ROW}[aria-selected=true]`);
  expect(await p.text(`${ROW}[aria-selected=true] .name`)).toBe("Paper Boats");
  expect(await p.calls("search")).toEqual([]);
  expect(await p.attr("header input", "value")).toBeNull();
});

test("a link opened on the desktop is shown when the app starts", async () => {
  p = await Page.open(`link=spotify:album:${ID}`);
  await p.see("main .hero h1");
  expect(await p.calls("album")).toHaveLength(1);
});
