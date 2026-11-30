import { expect, test } from "vitest";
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
