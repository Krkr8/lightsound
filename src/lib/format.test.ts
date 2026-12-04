import { expect, test } from "vitest";
import { albumKind, copyrightLine, formatDuration, formatReleaseDate, formatTotalDuration, imageForDisplay, joinArtists, releaseYear } from "./format";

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

test("copyrightLine adds the right symbol once", () => {
  expect(copyrightLine({ text: "2026 Tidewater Records", type: "C" })).toBe("© 2026 Tidewater Records");
  expect(copyrightLine({ text: "2026 Tidewater Records", type: "P" })).toBe("℗ 2026 Tidewater Records");
  expect(copyrightLine({ text: "© 2026 Tidewater", type: "C" })).toBe("© 2026 Tidewater");
  expect(copyrightLine({ text: "(P) 2026 Tidewater", type: "P" })).toBe("(P) 2026 Tidewater");
});

const images = [
  { url: "640", width: 640 },
  { url: "64", width: 64 },
  { url: "300", width: 300 },
];

test("imageForDisplay picks the smallest image that covers the shown size", () => {
  expect(imageForDisplay(images, 40, 1)).toBe("64");
  expect(imageForDisplay(images, 80, 1)).toBe("300");
  expect(imageForDisplay(images, 200, 1)).toBe("300");
});

test("imageForDisplay accounts for the screen's pixel ratio", () => {
  expect(imageForDisplay(images, 40, 2)).toBe("300"); // 80 device px
  expect(imageForDisplay(images, 200, 2)).toBe("640"); // 400 device px
  expect(imageForDisplay(images, 30, 1.5)).toBe("64"); // 45 device px
});

test("imageForDisplay takes a ratio of 1 when the screen has none", () => {
  expect(imageForDisplay(images, 80)).toBe("300");
});

test("imageForDisplay falls back to the largest image, and to nothing without images", () => {
  expect(imageForDisplay(images, 1000, 1)).toBe("640");
  expect(imageForDisplay([], 40, 1)).toBeUndefined();
  expect(imageForDisplay(undefined, 40, 1)).toBeUndefined();
});
