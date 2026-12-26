/** What someone can paste into a bug report. Everything that says who they are or what they play is left out. */
import type { Limits } from "./budget";

const MOST = 50;

/** Takes out sign-ins, ids, addresses, names in quotes, and the user's folder. */
export function scrub(text: string): string {
  return text
    .replace(/[^\s@"'“”<>()]+@[^\s@"'“”<>()]+\.[a-z]+/gi, "[email]")
    .replace(/(\/home\/|\/Users\/|[A-Z]:\\Users\\)[^/\\\s"']+/gi, "$1[user]")
    .replace(/(users?[:/])[^:/\s?"']+/gi, "$1[user]")
    .replace(/(https?:\/\/[^\s?"']+)\?[^\s"']*/gi, "$1?[…]")
    .replace(/“[^”]*”|"[^"]*"/g, "“…”")
    .replace(/[\w%+=~-]{16,}(\.[\w%+=~-]+)*/g, "[id]")
    .slice(0, 300);
}

/** The message, and what caused it: "fetch failed" alone doesn't tell a lost connection from a bad certificate. */
function words(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const { cause } = error;
  if (!(cause instanceof Error)) return error.message;
  const code = (cause.cause as { code?: unknown } | undefined)?.code;
  return `${error.message} (${cause.message}${typeof code === "string" ? `, ${code}` : ""})`;
}

interface Entry { at: number; where: string; what: string; times: number }

/** The last errors since the start, kept in memory only. */
export class ErrorLog {
  private readonly list: Entry[] = [];

  constructor(private readonly clock: () => number = Date.now) {}

  /** `where`: a command or a part of the app. */
  add(where: string, error: unknown): void {
    const what = scrub(words(error)).replace(/\s+/g, " ");
    const at = this.clock();
    const last = this.list.at(-1);
    if (last && last.where === where && last.what === what) {
      last.at = at;
      last.times++;
      return;
    }
    this.list.push({ at, where, what, times: 1 });
    if (this.list.length > MOST) this.list.shift();
  }

  lines(): string[] {
    return this.list.map((e) => `${stamp(e.at)} ${e.where}: ${e.what}${e.times > 1 ? ` (${e.times} times)` : ""}`);
  }
}

/** UTC, to the second. */
const stamp = (at: number): string => new Date(at).toISOString().slice(0, 19).replace("T", " ");

export interface ReportFacts {
  /** The app's version, the system and what draws the window, one a line. */
  about: string[];
  player: string;
  /** Which sign-ins there are, and whether they are kept. */
  signIns: string;
  perHour: { automatic: number; user: number };
  limits: Limits;
  errors: string[];
  now: number;
}

export function report(f: ReportFacts): string {
  const limits = Object.entries(f.limits).map(([group, until]) => `${group} until ${stamp(until)}`);
  return [
    ...f.about,
    `Player: ${f.player}`,
    `Signed in: ${f.signIns}`,
    `Requests to Spotify in the last hour: ${f.perHour.user} from you, ${f.perHour.automatic} automatic`,
    `Spotify's limits: ${limits.join(", ") || "none"}`,
    `Time (UTC): ${stamp(f.now)}`,
    "",
    f.errors.length ? "Errors since the start:" : "No errors since the start.",
    ...f.errors,
  ].join("\n");
}
