import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Every non-test source file under core/, which also runs inside the Windows app's page. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "fixtures" ? [] : sources(p);
    return p.endsWith(".ts") && !p.endsWith(".test.ts") ? [p] : [];
  });
}

describe("core", () => {
  it("core imports nothing from Node or Electron", () => {
    const root = new URL(".", import.meta.url).pathname;
    const offenders = sources(root).filter((f) =>
      /from\s+"(node:[^"]+|electron|electron-updater)"/.test(readFileSync(f, "utf8")),
    );
    expect(offenders.map((f) => f.slice(root.length))).toEqual([]);
  });

  it("core uses no Node globals", () => {
    const root = new URL(".", import.meta.url).pathname;
    const offenders = sources(root).filter((f) =>
      /(?<![\w.])(Buffer|process|__dirname|__filename|require)\s*[.(]/.test(readFileSync(f, "utf8")),
    );
    expect(offenders.map((f) => f.slice(root.length))).toEqual([]);
  });
});
