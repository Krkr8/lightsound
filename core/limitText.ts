/** Text for a Spotify limit that ends at `until` (ms epoch), in local 24 h time. */
export function limitMessage(until: number, now = Date.now()): string {
  const d = new Date(until);
  const p = (n: number) => String(n).padStart(2, "0");
  const next = new Date(now);
  next.setDate(next.getDate() + 1);
  const day = d.toDateString() === next.toDateString() ? " tomorrow" : "";
  return `Spotify is limiting requests until ${p(d.getHours())}:${p(d.getMinutes())}${day}`;
}
