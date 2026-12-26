export type LinkKind = "track" | "album" | "artist" | "playlist";
export interface SpotifyLink { kind: LinkKind; id: string }

const KINDS = "track|album|artist|playlist";
const ID = "([0-9A-Za-z]{22})";
const URI = new RegExp(`^spotify:(?:user:[^:]+:)?(${KINDS}):${ID}$`);
const PATH = new RegExp(`^/(?:intl-[a-z-]+/)?(?:embed/)?(?:user/[^/]+/)?(${KINDS})/${ID}/?$`, "i");

/** What a Spotify link points to ("https://open.spotify.com/…" or "spotify:…"); null for anything else. */
export function parseLink(text: string): SpotifyLink | null {
  const t = text.trim();
  let found = URI.exec(t);
  if (!found && /^(https?:\/\/)?(open|play)\.spotify\.com\//i.test(t)) {
    try {
      found = PATH.exec(new URL(/^http/i.test(t) ? t : `https://${t}`).pathname);
    } catch {
      return null;
    }
  }
  return found && { kind: found[1].toLowerCase() as LinkKind, id: found[2] };
}

/** The address of a song, album, artist or playlist on Spotify's website; null for what has none (local files, Liked Songs). */
export function webLink(uri: string): string | null {
  const m = /^spotify:(track|album|artist|playlist|episode|show):([0-9A-Za-z]+)$/.exec(uri);
  return m && `https://open.spotify.com/${m[1]}/${m[2]}`;
}
