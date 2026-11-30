import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

/** Custom properties declared in the `:root` block of tokens.css (comments stripped). */
function rootTokens(css: string): Map<string, string> {
  const root = css.replace(/\/\*[\s\S]*?\*\//g, "").match(/:root\s*\{([\s\S]*?)\}/);
  if (!root) throw new Error("tokens.css has no :root block");
  const tokens = new Map<string, string>();
  for (const m of root[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) tokens.set(m[1], m[2].trim());
  return tokens;
}

// The reference look (spec "Look"); later tasks only consume these.
const EXPECTED: Record<string, string> = {
  "--bg": "#000000",
  "--panel": "#080808",
  "--text": "#ffffff",
  "--text-2": "#9b9b9b",
  "--text-3": "#5d5d5d",
  "--search-bg": "#f1f1f1",
  "--search-text": "#000000",
  "--progress": "#0c1b6a",
  "--slider-track": "#414141",
  "--liked": "#f21c2c",
  "--tile-1": "#c30dd2",
  "--tile-2": "#c71b1b",
  "--tile-3": "#7d25ed",
  "--tile-4": "#207c29",
  "--tile-5": "#121f4a",
  "--tile-6": "#35827d",
  "--radius": "16px",
  "--accent": "#3d5afe",
  "--accent-hover": "#5c74ff",
  "--accent-ink": "#ffffff",
  "--font": '"Poppins", system-ui, sans-serif',
};

describe("reference look tokens", () => {
  const tokens = rootTokens(read("./tokens.css"));

  for (const [name, value] of Object.entries(EXPECTED)) {
    it(`${name} is ${value}`, () => {
      expect(tokens.get(name)).toBe(value);
    });
  }

  it("retires the violet accent from the interface", () => {
    expect(read("./tokens.css").toLowerCase()).not.toContain("#7c5cff");
  });
});

describe("Poppins", () => {
  it("bundles weights 400, 500, 600 and 700", () => {
    const main = read("../main.ts");
    for (const w of [400, 500, 600, 700]) expect(main).toContain(`import "@fontsource/poppins/${w}.css";`);
  });
});

// Contrast on black / #080808: --text-3 (#5d5d5d, ~3:1) and --accent (#3d5afe, ~3.9:1) are for
// fills, borders and icons only; text uses --text-2 and --accent-hover (#5c74ff, ~5.3:1).
describe("readable text colours", () => {
  const src = (rel: string) => read(`../${rel}`);

  it("placeholders never use --text-3", () => {
    expect(src("pages/SettingsPage.svelte")).not.toMatch(/::placeholder\s*\{[^}]*--text-3/);
  });

  it.each([
    ["components/TrackTable.svelte", /\.row\.current \.name \{ color: var\(--accent-hover\); \}/],
    ["components/panel/QueueRow.svelte", /\.current \.name \{ color: var\(--accent-hover\); \}/],
    ["components/SortMenu.svelte", /\.on \{ color: var\(--accent-hover\); \}/],
    ["components/panel/DevicesView.svelte", /\.current \{[^}]*color: var\(--accent-hover\);/],
  ])("%s colours its selected text with --accent-hover", (file, rule) => {
    expect(src(file)).toMatch(rule);
  });
});
