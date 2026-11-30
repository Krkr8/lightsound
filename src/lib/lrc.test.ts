import { describe, expect, it } from "vitest";
import { activeLine, parseLrc, plainLines } from "./lrc";

describe("parseLrc", () => {
  it("parses_two_stamps_on_one_line", () => {
    expect(parseLrc("[00:12.50][01:02.00]Chorus\n[00:05.00]Intro")).toEqual([
      { timeMs: 5000, text: "Intro" },
      { timeMs: 12500, text: "Chorus" },
      { timeMs: 62000, text: "Chorus" },
    ]);
  });
  it("skips_metadata_tags", () => {
    expect(parseLrc("[ar:Someone]\n[ti:Song]\n[length: 03:20]\n[00:01.00]Hi")).toEqual([{ timeMs: 1000, text: "Hi" }]);
  });
  it("reads three-digit fractions and lines without a fraction", () => {
    expect(parseLrc("[01:02.345]a\n[00:03]b")).toEqual([
      { timeMs: 3000, text: "b" },
      { timeMs: 62345, text: "a" },
    ]);
  });
  it("drops word-level stamps from the text", () => {
    expect(parseLrc("[00:01.00]<00:01.00>Hello <00:01.50>world")).toEqual([{ timeMs: 1000, text: "Hello world" }]);
  });
  it("applies the [offset:] tag (positive shows lines earlier)", () => {
    expect(parseLrc("[offset:+500]\n[00:02.00]a\n[00:00.20]b")).toEqual([
      { timeMs: 0, text: "b" },
      { timeMs: 1500, text: "a" },
    ]);
  });
  it("keeps empty timed lines as pauses, trimmed", () => {
    expect(parseLrc("[00:01.00]  a  \n[00:02.00]")).toEqual([
      { timeMs: 1000, text: "a" },
      { timeMs: 2000, text: "" },
    ]);
  });
});

describe("activeLine", () => {
  const lines = [{ timeMs: 1000, text: "a" }, { timeMs: 2000, text: "b" }, { timeMs: 3000, text: "c" }];
  it("active_line_before_first_is_minus_one", () => expect(activeLine(lines, 999)).toBe(-1));
  it("active_line_at_exact_stamp", () => expect(activeLine(lines, 2000)).toBe(1));
  it("last line after the end", () => expect(activeLine(lines, 99_000)).toBe(2));
  it("empty list", () => expect(activeLine([], 5)).toBe(-1));
});

describe("plainLines", () => {
  it("splits and trims, keeping blank lines as stanza breaks once", () => {
    expect(plainLines("a\r\n b \n\n\n c\n")).toEqual(["a", "b", "", "c"]);
  });
});
