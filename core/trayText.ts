import type { PlayerState } from "./models";

const LONGEST = 60;

/** The song as the tray shows it, or null when there is none. */
export function traySong(s: Pick<PlayerState, "title" | "artists"> | null): string | null {
  if (!s?.title) return null;
  const text = [s.title, s.artists.map((a) => a.name).join(", ")].filter(Boolean).join(" · ");
  const letters = [...text];
  return letters.length > LONGEST ? `${letters.slice(0, LONGEST - 1).join("").trimEnd()}…` : text;
}
