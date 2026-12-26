import { expect, test } from "vitest";
import { isSetUp } from "./auth";

const base = { hasClientId: true, streaming: false, streamingSaved: false, needsReconnect: false, library: true, keepsSignIn: true };

test("set up once the library is connected, with or without the optional metadata login", () => {
  expect(isSetUp(base)).toBe(true);
  expect(isSetUp({ ...base, streaming: true })).toBe(true);
});

test("not set up without the library", () => {
  expect(isSetUp({ ...base, streaming: true, library: false })).toBe(false);
});
