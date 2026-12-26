import type { BrowserWindow, Menu as MenuT, MenuItemConstructorOptions, NativeImage, Tray as TrayT } from "electron";

export type TrayAction = { kind: "command"; command: "toggle_play" | "next" | "prev" } | { kind: "show" } | { kind: "quit" };

export function trayAction(id: string): TrayAction | null {
  switch (id) {
    case "toggle": return { kind: "command", command: "toggle_play" };
    case "next": return { kind: "command", command: "next" };
    case "prev": return { kind: "command", command: "prev" };
    case "show": return { kind: "show" };
    case "quit": return { kind: "quit" };
    default: return null;
  }
}

export const NO_SONG = "Nothing is playing";

/** `song`: what plays, from core/trayText.ts. Choosing it opens the window. */
export function trayMenuTemplate(onId: (id: string) => void, song: string | null = null): MenuItemConstructorOptions[] {
  const item = (id: string, label: string): MenuItemConstructorOptions => ({ label, click: () => onId(id) });
  return [
    // A single & would underline the next letter.
    song ? item("show", song.replaceAll("&", "&&")) : { label: NO_SONG, enabled: false },
    { type: "separator" },
    item("toggle", "Play / pause"),
    item("next", "Next"),
    item("prev", "Previous"),
    { type: "separator" },
    item("show", "Show LightSound"),
    item("quit", "Quit"),
  ];
}

export interface TrayDeps {
  Tray: new (icon: NativeImage | string) => TrayT;
  Menu: typeof MenuT;
  icon: string;
  run(command: string): void;
  show(): void;
  quit(): void;
}

export interface AppTray {
  /** Puts the song in the tooltip and at the top of the menu. */
  song(text: string | null): void;
  destroy(): void;
}

export function createTray(d: TrayDeps): AppTray {
  const tray = new d.Tray(d.icon);
  const perform = (id: string) => {
    const a = trayAction(id);
    if (!a) return;
    if (a.kind === "command") d.run(a.command);
    else if (a.kind === "show") d.show();
    else d.quit();
  };
  let shown: string | null | undefined;
  const song = (text: string | null) => {
    if (text === shown) return;
    shown = text;
    tray.setToolTip(text ?? "LightSound");
    // On Linux a menu can't be changed once it is set, only replaced.
    tray.setContextMenu(d.Menu.buildFromTemplate(trayMenuTemplate(perform, text)));
  };
  song(null);
  tray.on("click", () => d.show());
  return { song, destroy: () => tray.destroy() };
}

/** Brings the window back from hidden/minimised and focuses it. */
export function showWindow(win: BrowserWindow | null): void {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}
