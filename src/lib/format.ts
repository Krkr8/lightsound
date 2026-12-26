/** The text is English; dates and numbers look as they do in the computer's region ("6 Dec 2026", "46.769.492"). */
export function localeFor(region: string | null | undefined, system: string): string {
  const own = region || new Intl.Locale(system).maximize().region;
  return own && /^[A-Z]{2}$/.test(own) ? `en-${own}` : "en-US";
}
const LOCALE = typeof window === "undefined" ? "en-US" : localeFor(window.lightsound?.region, new Intl.DateTimeFormat().resolvedOptions().locale);

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** A time as a screen reader should say it: "1 minute 29 seconds". */
export function spokenTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const parts = [[Math.floor(total / 3600), "hour"], [Math.floor((total % 3600) / 60), "minute"], [total % 60, "second"]] as const;
  const said = parts.filter(([n]) => n > 0).map(([n, unit]) => `${n} ${unit}${n === 1 ? "" : "s"}`);
  return said.join(" ") || "0 seconds";
}

/** Spotify's "Date added" wording: "7 hours ago", "1 week ago", then the date after four weeks. */
export function formatAddedAt(value: string, now = new Date(), locale = LOCALE): string {
  const date = new Date(value);
  const secs = Math.floor((now.getTime() - date.getTime()) / 1000);
  const ago = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
  if (secs >= 0) {
    if (secs < 3600) return ago(Math.max(1, Math.floor(secs / 60)), "minute");
    if (secs < 86400) return ago(Math.floor(secs / 3600), "hour");
    if (secs < 7 * 86400) return ago(Math.floor(secs / 86400), "day");
    if (secs < 28 * 86400) return ago(Math.floor(secs / (7 * 86400)), "week");
  }
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric" }).format(date);
}

/** "46,769,492" */
export const formatCount = (n: number, locale = LOCALE): string => n.toLocaleString(locale);

export function joinArtists(artists: { name: string }[]): string {
  return artists.map((a) => a.name).join(", ");
}

/** Largest image URL, or undefined. */
export function bestImage(images: { url: string; width?: number | null }[] | undefined): string | undefined {
  if (!images?.length) return undefined;
  return [...images].sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0].url;
}

/** Smallest image that is at least `min` px wide (falls back to the largest). */
export function imageFor(images: { url: string; width?: number | null }[] | undefined, min: number): string | undefined {
  if (!images?.length) return undefined;
  const sorted = [...images].sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
  return (sorted.find((i) => (i.width ?? 0) >= min) ?? sorted[sorted.length - 1]).url;
}

/** "Album", "Single", "EP" (a single with 4+ songs) or "Compilation". */
export function albumKind(album: { album_type: string | null; total_tracks: number }): string {
  if (album.album_type === "single") return album.total_tracks >= 4 ? "EP" : "Single";
  if (album.album_type === "compilation") return "Compilation";
  return "Album";
}

/** Long form used in album headers: "45 sec", "38 min 12 sec", "1 hr 5 min". */
export function formatTotalDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h} hr ${m} min`;
  if (m > 0) return `${m} min ${s} sec`;
  return `${s} sec`;
}

export function releaseYear(date: string | null): string {
  return date ? date.slice(0, 4) : "";
}

/** Spotify release dates come as "2026", "2026-03" or "2026-03-01". */
export function formatReleaseDate(date: string | null, locale = LOCALE): string {
  if (!date) return "";
  const [y, m, d] = date.split("-").map(Number);
  if (!m) return String(y);
  const when = new Date(Date.UTC(y, m - 1, d || 1));
  const opts: Intl.DateTimeFormatOptions = d
    ? { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }
    : { month: "long", year: "numeric", timeZone: "UTC" };
  return new Intl.DateTimeFormat(locale, opts).format(when);
}

/** "© 2026 Label" / "℗ 2026 Label", without doubling a symbol already in the text. */
export function copyrightLine(c: { text: string; type: string }): string {
  const text = c.text.trim();
  if (/^(©|℗|\(c\)|\(p\))/i.test(text)) return text;
  return `${c.type.toUpperCase() === "P" ? "℗" : "©"} ${text}`;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
/** A playlist description as text: Spotify sends it as HTML ("Rock &amp; <a …>Roll</a>"). */
export function plainText(html: string): string {
  return html.replace(/<[^>]+>/g, "").replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (all, hex, dec, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? all;
    const code = parseInt(hex ?? dec, hex ? 16 : 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}
