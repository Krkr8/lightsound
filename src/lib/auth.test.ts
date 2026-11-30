import { expect, test } from "vitest";
import { isSetUp } from "./auth";

const base = { hasClientId: true, streaming: false, streamingSaved: false, needsReconnect: false, library: true };

test("set up when playback is connected", () => {
  expect(isSetUp({ ...base, streaming: true })).toBe(true);
});

test("set up while saved playback credentials are still reconnecting", () => {
  expect(isSetUp({ ...base, streamingSaved: true })).toBe(true);
});

test("not set up without the library", () => {
  expect(isSetUp({ ...base, streaming: true, library: false })).toBe(false);
});

test("not set up without any playback login", () => {
  expect(isSetUp(base)).toBe(false);
});
