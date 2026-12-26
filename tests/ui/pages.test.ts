// Every page opens without an error, and axe finds nothing serious on it.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Page } from "./browser";

const axe = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");

/** Serious and critical findings, as "rule: selector". */
async function findings(p: Page): Promise<string[]> {
  await p.eval((code) => { if (!("axe" in window)) (0, eval)(code); }, axe);
  return p.eval(async () => {
    type Result = { violations: { id: string; impact: string; nodes: { target: string[] }[] }[] };
    const { run } = (window as unknown as { axe: { run(root: Document, o: unknown): Promise<Result> } }).axe;
    // Contrast depends on the cover behind the text; the colours are checked in coverColor.test.ts.
    const { violations } = await run(document, { resultTypes: ["violations"], rules: { "color-contrast": { enabled: false } } });
    return violations.filter((v) => ["serious", "critical"].includes(v.impact)).flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(" ")}`));
  });
}

const PAGES: [name: string, route: { name: string; id?: string; q?: string }, there: string][] = [
  ["Home", { name: "home" }, "section.quick"],
  ["Liked Songs", { name: "liked" }, "[role=row][aria-rowindex='3']"],
  ["a playlist", { name: "playlist", id: "pl1" }, "[role=row][aria-rowindex='3']"],
  ["an album", { name: "album", id: "al0" }, "[role=row][aria-rowindex='3']"],
  ["an artist", { name: "artist", id: "ar0" }, "[role=row][aria-rowindex='3']"],
  ["search", { name: "search", q: "a" }, "[role=listitem]"],
  ["the library", { name: "library" }, "main .cards button"],
  ["a section", { name: "section", id: "artists" }, "main .card"],
  ["lyrics", { name: "lyrics" }, "main p, main button"],
  ["settings", { name: "settings" }, "main input"],
];

describe("pages", () => {
  let p: Page;
  beforeAll(async () => { p = await Page.open(); });
  afterAll(() => p.close());

  test.each(PAGES)("%s", async (_name, route, there) => {
    await p.go(route);
    await p.see(there);
    expect(await findings(p)).toEqual([]);
    expect(p.errors).toEqual([]);
  });
});

test("the setup screen", async () => {
  const p = await Page.open("onboarding");
  await p.see("input");
  expect(await findings(p)).toEqual([]);
  expect(p.errors).toEqual([]);
  await p.close();
});
