import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** Started with the computer: no window, only the tray icon. */
export const HIDDEN = "--hidden";

const ENTRY = `[Desktop Entry]
Type=Application
Name=LightSound
Comment=Starts LightSound in the tray
TryExec=lightsound
Exec=lightsound ${HIDDEN}
Icon=lightsound
X-GNOME-Autostart-enabled=true
`;

/** Starting with the computer, the way Linux desktops do it: a file in the autostart folder. */
export class Autostart {
  readonly #file: string;

  constructor(configBase: string) {
    this.#file = join(configBase, "autostart", "lightsound.desktop");
  }

  on(): boolean {
    if (!existsSync(this.#file)) return false;
    // The desktop's own settings switch an entry off without deleting it.
    return !/^(Hidden\s*=\s*true|X-GNOME-Autostart-enabled\s*=\s*false)\s*$/im.test(readFileSync(this.#file, "utf8"));
  }

  set(on: boolean): void {
    if (!on) return rmSync(this.#file, { force: true });
    mkdirSync(dirname(this.#file), { recursive: true });
    writeFileSync(this.#file, ENTRY);
  }
}
