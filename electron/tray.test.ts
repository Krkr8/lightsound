import { expect, test } from "vitest";
import { trayAction, trayMenuTemplate } from "./tray";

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
  expect(t.map((i) => i.label ?? i.type)).toEqual(["Play / pause", "Next", "Previous", "separator", "Show LightSound", "Quit"]);
});
