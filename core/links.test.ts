import { describe, expect, it } from "vitest";
import { parseLink, webLink } from "./links";

const ID = "4uLU6hMCjMI75M1A2tKUQC";

describe("parseLink", () => {
  it.each([
    [`https://open.spotify.com/track/${ID}?si=abc`, "track"],
    [`https://open.spotify.com/intl-de/album/${ID}`, "album"],
    [`open.spotify.com/artist/${ID}/`, "artist"],
    [`  https://open.spotify.com/playlist/${ID}#x  `, "playlist"],
    [`https://open.spotify.com/embed/playlist/${ID}`, "playlist"],
    [`https://open.spotify.com/user/nora/playlist/${ID}`, "playlist"],
    [`spotify:track:${ID}`, "track"],
    [`spotify:user:nora:playlist:${ID}`, "playlist"],
  ])("%s", (text, kind) => expect(parseLink(text)).toEqual({ kind, id: ID }));

  it.each([
    "low tide", "", "https://open.spotify.com/", `https://example.com/track/${ID}`, `https://open.spotify.com.example.com/track/${ID}`,
    `https://open.spotify.com/episode/${ID}`, "https://open.spotify.com/track/short", `spotify:track:${ID}:x`, `spotify:track:../${ID}`,
  ])("not a link to open: %s", (text) => expect(parseLink(text)).toBeNull());
});

it("webLink", () => {
  expect(webLink(`spotify:album:${ID}`)).toBe(`https://open.spotify.com/album/${ID}`);
  expect(webLink("spotify:local:a:b:c:1")).toBeNull();
  expect(webLink("spotify:collection:tracks")).toBeNull();
});
