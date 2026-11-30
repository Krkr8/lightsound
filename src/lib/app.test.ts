import { expect, test } from "vitest";
import { APP_NAME } from "./app";

test("display name comes from one constant", () => {
  expect(APP_NAME).toBe("LightSound");
});
