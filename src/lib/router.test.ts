import { describe, expect, it, test } from "vitest";
import { Router } from "./router.svelte";

test("starts at home with no history", () => {
  const r = new Router();
  expect(r.current).toEqual({ name: "home" });
  expect(r.canBack).toBe(false);
  expect(r.canForward).toBe(false);
});

test("back and forward walk the history", () => {
  const r = new Router();
  r.go({ name: "playlist", id: "a" });
  r.go({ name: "playlist", id: "b" });
  r.back();
  expect(r.current).toEqual({ name: "playlist", id: "a" });
  expect(r.canForward).toBe(true);
  r.forward();
  expect(r.current).toEqual({ name: "playlist", id: "b" });
});

test("going somewhere new after back drops forward history", () => {
  const r = new Router();
  r.go({ name: "playlist", id: "a" });
  r.back();
  r.go({ name: "playlist", id: "c" });
  expect(r.canForward).toBe(false);
  r.back();
  expect(r.current).toEqual({ name: "home" });
});

test("going to the current route does not add history", () => {
  const r = new Router();
  r.go({ name: "home" });
  expect(r.canBack).toBe(false);
});

test("back and forward work across the Milestone 2 routes", () => {
  const r = new Router();
  r.go({ name: "album", id: "al" });
  r.go({ name: "artist", id: "ar" });
  r.go({ name: "liked" });
  r.go({ name: "library" });
  r.back();
  expect(r.current).toEqual({ name: "liked" });
  r.back();
  r.back();
  expect(r.current).toEqual({ name: "album", id: "al" });
  r.forward();
  expect(r.current).toEqual({ name: "artist", id: "ar" });
});

test("replace swaps the current entry without adding history", () => {
  const r = new Router();
  r.go({ name: "search", q: "a" });
  r.replace({ name: "search", q: "ab" });
  r.replace({ name: "search", q: "abc" });
  expect(r.current).toEqual({ name: "search", q: "abc" });
  r.back();
  expect(r.current).toEqual({ name: "home" });
  expect(r.canBack).toBe(false);
  r.forward();
  expect(r.current).toEqual({ name: "search", q: "abc" });
});

test("replace keeps forward history", () => {
  const r = new Router();
  r.go({ name: "search", q: "a" });
  r.go({ name: "album", id: "x" });
  r.back();
  r.replace({ name: "search", q: "b" });
  expect(r.canForward).toBe(true);
  r.forward();
  expect(r.current).toEqual({ name: "album", id: "x" });
});

test("settings is a route like any other", () => {
  const r = new Router();
  r.go({ name: "liked" });
  r.go({ name: "settings" });
  expect(r.current).toEqual({ name: "settings" });
  r.go({ name: "settings" });
  r.back();
  expect(r.current).toEqual({ name: "liked" });
});

describe("visits", () => {
  it("going back finds the same visit; opening the page again starts a new one", () => {
    const r = new Router();
    r.go({ name: "liked" });
    const first = r.entry;
    first.scroll = 900;
    first.kept.set("list", [1]);
    r.go({ name: "artist", id: "a" });
    r.back();
    expect(r.entry).toBe(first);
    r.go({ name: "artist", id: "a" });
    r.go({ name: "liked" });
    expect(r.entry).toMatchObject({ scroll: 0 });
    expect(r.entry.kept.size).toBe(0);
  });
  it("visits far back give up their data, not their place", () => {
    const r = new Router();
    r.go({ name: "liked" });
    const old = r.entry;
    old.scroll = 900;
    old.kept.set("list", [1]);
    for (let i = 0; i < 10; i++) r.go({ name: "album", id: String(i) });
    expect(old.kept.size).toBe(1);
    r.go({ name: "home" });
    expect(old.kept.size).toBe(0);
    expect(old.scroll).toBe(900);
  });
});
