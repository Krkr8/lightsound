import { defineConfig } from "vitest/config";

// The page tests (`npm run test:ui`): the preview in a real browser, with made-up data.
export default defineConfig({
  test: { environment: "node", include: ["tests/ui/**/*.test.ts"], globalSetup: "tests/ui/setup.ts", testTimeout: 60_000, hookTimeout: 60_000 },
});
