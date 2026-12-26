import { execFile } from "node:child_process";
import { parseLink } from "../core/links";

const DESKTOP_FILE = "lightsound.desktop";
const TYPE = "x-scheme-handler/spotify";

type Run = (args: string[]) => Promise<string>;
const xdgMime: Run = (args) =>
  new Promise((ok, fail) => execFile("xdg-mime", args, { timeout: 10_000 }, (err, out) => (err ? fail(err) : ok(out))));

/** `spotify:` links that the desktop opens with this app. */
export class DesktopLinks {
  #waiting: string | null = null;

  constructor(argv: string[], private readonly run: Run = xdgMime) {
    this.given(argv);
  }

  /** Keeps the link among a start's arguments until the page takes it; false when there is none. */
  given(argv: string[]): boolean {
    const link = argv.find((a) => parseLink(a) !== null);
    if (link) this.#waiting = link;
    return link !== undefined;
  }
  take(): string | null {
    const link = this.#waiting;
    this.#waiting = null;
    return link;
  }

  async ours(): Promise<boolean> {
    return (await this.run(["query", "default", TYPE]).catch(() => "")).trim() === DESKTOP_FILE;
  }
  async makeOurs(): Promise<void> {
    try {
      await this.run(["default", DESKTOP_FILE, TYPE]);
    } catch {
      throw new Error("Couldn't change which app opens Spotify links. Try it in your desktop's settings.");
    }
  }
}
