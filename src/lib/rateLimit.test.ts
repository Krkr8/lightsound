import { expect, it } from "vitest";
import { rateLimitMessage } from "./rateLimit";

it("formats the end of the limit as local 24 h time", () => {
  const until = new Date(2026, 11, 1, 7, 5).getTime();
  expect(rateLimitMessage(until)).toBe("Spotify is limiting requests until 07:05");
  expect(rateLimitMessage(new Date(2026, 11, 1, 23, 59).getTime())).toBe("Spotify is limiting requests until 23:59");
});
