/** Toast text for a Spotify rate limit ending at `until` (ms epoch), in local 24 h time. */
export function rateLimitMessage(until: number): string {
  const d = new Date(until);
  const p = (n: number) => String(n).padStart(2, "0");
  return `Spotify is limiting requests until ${p(d.getHours())}:${p(d.getMinutes())}`;
}
