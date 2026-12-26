// Runs once for all page tests: builds the preview, serves it, and starts one headless browser.
import { spawn } from "node:child_process";
import { existsSync, globSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { build, preview } from "vite";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext { site: string; devtools: string }
}

/** An installed Chrome or Chromium: `CHROME_PATH`, the usual names, or the one Playwright downloaded. */
function findBrowser(): string {
  const names = ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser"];
  const installed = (process.env.PATH ?? "").split(delimiter).flatMap((dir) => names.map((n) => join(dir, n)));
  const downloaded = globSync(join(homedir(), ".cache/ms-playwright/chromium*/chrome-linux*/{headless_shell,chrome}")).sort().reverse();
  const found = [process.env.CHROME_PATH ?? "", ...installed, ...downloaded].find((p) => p && existsSync(p));
  if (!found) throw new Error("The page tests need Chrome or Chromium. Install one, or set CHROME_PATH to it.");
  return found;
}

export default async function setup(project: TestProject) {
  const work = mkdtempSync(join(tmpdir(), "lightsound-ui-"));
  const outDir = join(work, "site");
  const common = { root: join(import.meta.dirname, "../.."), logLevel: "error" as const };
  await build({ ...common, build: { outDir, emptyOutDir: true, minify: false, rollupOptions: { input: "preview.html" } } });
  const site = await preview({ ...common, build: { outDir }, preview: { port: 0, strictPort: false, host: "127.0.0.1" } });

  const browser = spawn(findBrowser(), [
    "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${join(work, "profile")}`,
    "--no-first-run", "--disable-background-networking", "--disable-gpu", "--mute-audio", "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });
  const devtools = await new Promise<string>((ok, fail) => {
    let said = "";
    const late = setTimeout(() => fail(new Error(`The browser didn't start:\n${said}`)), 60_000);
    browser.on("exit", () => fail(new Error(`The browser stopped:\n${said}`)));
    browser.stderr.on("data", (d) => {
      said += d;
      const url = /DevTools listening on (ws:\S+)/.exec(said)?.[1];
      if (url) { clearTimeout(late); ok(url); }
    });
  });

  const { port } = site.httpServer.address() as { port: number };
  project.provide("site", `http://127.0.0.1:${port}/preview.html`);
  project.provide("devtools", devtools);
  return async () => {
    const gone = new Promise((r) => browser.on("exit", r));
    browser.kill();
    await Promise.all([gone, site.close()]);
    rmSync(work, { recursive: true, force: true, maxRetries: 3 });
  };
}
