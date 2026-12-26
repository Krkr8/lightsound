import { expect, it, vi } from "vitest";
import { DesktopLinks } from "./links";

const LINK = "spotify:album:4uLU6hMCjMI75M1A2tKUQC";

it("hands a link from the command line to the page once", () => {
  const l = new DesktopLinks(["/opt/LightSound/lightsound", "--ozone-platform=wayland", LINK]);
  expect([l.take(), l.take()]).toEqual([LINK, null]);
  expect(l.given(["/opt/LightSound/lightsound"])).toBe(false);
  expect(l.given(["lightsound", "spotify:evil:x", "--flag"])).toBe(false);
  expect(l.given(["lightsound", LINK])).toBe(true);
  expect(l.take()).toBe(LINK);
});

it("asks the desktop which app opens such links, and becomes that app", async () => {
  const run = vi.fn(async (args: string[]) => (args[0] === "query" ? "lightsound.desktop\n" : ""));
  const l = new DesktopLinks([], run);
  expect(await l.ours()).toBe(true);
  await l.makeOurs();
  expect(run).toHaveBeenLastCalledWith(["default", "lightsound.desktop", "x-scheme-handler/spotify"]);
});

it("without xdg-mime the answer is no, and changing it says what to do", async () => {
  const l = new DesktopLinks([], async () => { throw new Error("ENOENT"); });
  expect(await l.ours()).toBe(false);
  await expect(l.makeOurs()).rejects.toThrow("Try it in your desktop's settings");
});
