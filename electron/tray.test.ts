import { expect, test, vi } from "vitest";
import { createTray, trayAction, trayMenuTemplate, type TrayDeps } from "./tray";

test("tray menu items map to actions", () => {
  expect(trayAction("toggle")).toEqual({ kind: "command", command: "toggle_play" });
  expect(trayAction("next")).toEqual({ kind: "command", command: "next" });
  expect(trayAction("prev")).toEqual({ kind: "command", command: "prev" });
  expect(trayAction("show")).toEqual({ kind: "show" });
  expect(trayAction("quit")).toEqual({ kind: "quit" });
  expect(trayAction("other")).toBeNull();
});

test("tray menu has the legacy items", () => {
  const t = trayMenuTemplate(() => {});
  expect(t[0].enabled).toBe(false);
  expect(t.map((i) => i.label ?? i.type)).toEqual(["Nothing is playing", "separator", "Play / pause", "Next", "Previous", "separator", "Show LightSound", "Quit"]);
});

test("the song goes into the tooltip and the menu, only when it changes", () => {
  const tray = { setToolTip: vi.fn(), setContextMenu: vi.fn(), on: vi.fn(), destroy: vi.fn() };
  const show = vi.fn();
  const Menu = { buildFromTemplate: vi.fn((t) => t) };
  const t = createTray({ Tray: function () { return tray; }, Menu, icon: "x", run: vi.fn(), show, quit: vi.fn() } as unknown as TrayDeps);
  t.song("Rock & Roll · B");
  t.song("Rock & Roll · B");
  expect(tray.setToolTip.mock.calls).toEqual([["LightSound"], ["Rock & Roll · B"]]);
  const menu = tray.setContextMenu.mock.calls.at(-1)![0];
  expect(menu[0].label).toBe("Rock && Roll · B");
  menu[0].click();
  expect(show).toHaveBeenCalledTimes(1);
});
