import { expect, test } from "vitest";
import {
  albumKind, copyrightLine, formatAddedAt, formatCount, formatDuration, formatReleaseDate, formatTotalDuration, joinArtists, localeFor, plainText, releaseYear, spokenTime,
} from "./format";

test("formatDuration", () => {
  expect(formatDuration(0)).toBe("0:00");
  expect(formatDuration(61_000)).toBe("1:01");
  expect(formatDuration(3_600_000)).toBe("1:00:00");
  expect(formatDuration(-5)).toBe("0:00");
});

test("joinArtists", () => {
  expect(joinArtists([{ name: "A" }, { name: "B" }])).toBe("A, B");
  expect(joinArtists([])).toBe("");
});

test("albumKind labels albums, singles, EPs and compilations", () => {
  expect(albumKind({ album_type: "album", total_tracks: 12 })).toBe("Album");
  expect(albumKind({ album_type: "single", total_tracks: 1 })).toBe("Single");
  expect(albumKind({ album_type: "single", total_tracks: 5 })).toBe("EP");
  expect(albumKind({ album_type: "compilation", total_tracks: 20 })).toBe("Compilation");
  expect(albumKind({ album_type: null, total_tracks: 3 })).toBe("Album");
});

test("formatTotalDuration reads like Spotify's album header", () => {
  expect(formatTotalDuration(45_000)).toBe("45 sec");
  expect(formatTotalDuration(38 * 60_000 + 12_000)).toBe("38 min 12 sec");
  expect(formatTotalDuration(65 * 60_000 + 30_000)).toBe("1 hr 5 min");
});

test("release dates in every precision", () => {
  expect(releaseYear("2026-03-01")).toBe("2026");
  expect(releaseYear(null)).toBe("");
  expect(formatReleaseDate("2026-03-01")).toBe("March 1, 2026");
  expect(formatReleaseDate("2026-03")).toBe("March 2026");
  expect(formatReleaseDate("2026")).toBe("2026");
  expect(formatReleaseDate(null)).toBe("");
});

test("dates and numbers follow the region, words stay English", () => {
  expect(localeFor("GB", "en-US")).toBe("en-GB");
  expect(localeFor("", "de-AT")).toBe("en-AT");
  expect(localeFor(undefined, "de")).toBe("en-DE");
  expect(localeFor("419", "es-419")).toBe("en-US");
  expect(formatReleaseDate("2026-03-01", "en-GB")).toBe("1 March 2026");
  expect(formatAddedAt("2026-03-01T12:00:00Z", new Date("2026-12-26"), "en-GB")).toBe("1 Mar 2026");
  expect(formatCount(46_769_492, "en-DE")).toBe("46.769.492");
});

test("copyrightLine adds the right symbol once", () => {
  expect(copyrightLine({ text: "2026 Tidewater Records", type: "C" })).toBe("© 2026 Tidewater Records");
  expect(copyrightLine({ text: "2026 Tidewater Records", type: "P" })).toBe("℗ 2026 Tidewater Records");
  expect(copyrightLine({ text: "© 2026 Tidewater", type: "C" })).toBe("© 2026 Tidewater");
  expect(copyrightLine({ text: "(P) 2026 Tidewater", type: "P" })).toBe("(P) 2026 Tidewater");
});

test("says times in words", () => {
  expect(spokenTime(89_005)).toBe("1 minute 29 seconds");
  expect(spokenTime(3_601_000)).toBe("1 hour 1 second");
  expect(spokenTime(400)).toBe("0 seconds");
});

test("plainText reads a description that Spotify sends as HTML", () => {
  expect(plainText('Rock &amp; <a href="spotify:x">Roll</a> &#x27;n&#39; more &lt;3')).toBe("Rock & Roll 'n' more <3");
  expect(plainText("Fish &chips; &#0;")).toBe("Fish &chips; &#0;");
});
