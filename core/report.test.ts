import { expect, it } from "vitest";
import { ErrorLog, report, scrub } from "./report";

it("takes out everything private", () => {
  const secrets = [
    "BQDx1f_k-Zs83jfOe9Aa0PpQq1Rr2Ss3Tt4Uu5Vv6Ww7", // access token
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.abc", // JWT
    "0123456789abcdef0123456789abcdef", // Client ID
    "37i9dQZF1DXcBWIGoYBM5M", // playlist
    "someone@example.com", "jordan", "Sad songs",
  ];
  const text = `GET https://api.spotify.com/v1/playlists/${secrets[3]}?q=${secrets[0]} for ${secrets[4]}: ${secrets[1]} ${secrets[2]} ` +
    `spotify:user:jordan:collection /users/jordan/x /home/jordan/.config C:\\Users\\jordan\\AppData “Sad songs” "Sad songs"`;
  const out = scrub(text);
  for (const s of secrets) expect(out).not.toContain(s);
  expect(out).toContain("https://api.spotify.com/v1/playlists/[id]?[…]");
});

it("leaves ordinary messages alone", () => {
  for (const text of ["Spotify has a problem right now (503). Try again in a moment.", "Couldn't reach Spotify. Check your internet connection.", "TypeError: s.map is not a function (index-Bx3kQ.js:12:88)"]) {
    expect(scrub(text)).toBe(text);
  }
});

it("keeps the last 50 errors and counts repeats", () => {
  let t = 0;
  const log = new ErrorLog(() => (t += 1000));
  for (let i = 0; i < 60; i++) log.add("queue", `e${i}`);
  log.add("queue", "e59");
  log.add("queue", new Error("e59"));
  log.add("page", new Error("no", { cause: new Error("fetch failed", { cause: { code: "ECONNRESET" } }) }));
  const lines = log.lines();
  expect(lines).toHaveLength(50);
  expect(lines.at(-2)).toBe("1970-01-01 00:01:02 queue: e59 (3 times)");
  expect(lines.at(-1)).toBe("1970-01-01 00:01:03 page: no (fetch failed, ECONNRESET)");
});

it("lists limits with their end", () => {
  const text = report({ about: ["LightSound 1"], player: "ready", signIns: "library", perHour: { automatic: 3, user: 4 }, limits: { "me/tracks": 60_000 }, errors: [], now: 0 });
  expect(text.split("\n")).toEqual([
    "LightSound 1", "Player: ready", "Signed in: library", "Requests to Spotify in the last hour: 4 from you, 3 automatic",
    "Spotify's limits: me/tracks until 1970-01-01 00:01:00", "Time (UTC): 1970-01-01 00:00:00", "", "No errors since the start.",
  ]);
});
