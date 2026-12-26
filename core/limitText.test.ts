import { expect, it } from "vitest";
import { limitMessage } from "./limitText";

it("formats the end of the limit as local 24 h time", () => {
  const until = new Date(2026, 11, 1, 7, 5).getTime();
  expect(limitMessage(until)).toBe("Spotify is limiting requests until 07:05");
  expect(limitMessage(new Date(2026, 11, 1, 23, 59).getTime())).toBe("Spotify is limiting requests until 23:59");
});

it("says so when the limit ends the next day", () => {
  const now = new Date(2026, 11, 31, 22, 0).getTime();
  expect(limitMessage(new Date(2027, 0, 1, 7, 5).getTime(), now)).toBe("Spotify is limiting requests until 07:05 tomorrow");
  expect(limitMessage(new Date(2026, 11, 31, 23, 5).getTime(), now)).toBe("Spotify is limiting requests until 23:05");
});
