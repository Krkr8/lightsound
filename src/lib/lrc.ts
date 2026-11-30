/** Time-synced lyrics in LRC format: `[mm:ss.xx]text`, several stamps allowed per line. */
export type LyricLine = { timeMs: number; text: string };

const STAMP = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
/** Word-level stamps of "enhanced" LRC (`<mm:ss.xx>`); we time whole lines only. */
const WORD_STAMP = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;
const OFFSET = /^\[offset:\s*([+-]?\d+)\s*\]/i;

export function parseLrc(text: string): LyricLine[] {
  const out: LyricLine[] = [];
  let offset = 0;
  for (const raw of text.split(/\r?\n/)) {
    const off = OFFSET.exec(raw.trim());
    if (off) {
      offset = Number(off[1]);
      continue;
    }
    const stamps: number[] = [];
    let rest = raw;
    // Read the stamps at the start of the line; anything else in brackets ([ar:], [length:]) is metadata.
    for (;;) {
      STAMP.lastIndex = 0;
      const m = STAMP.exec(rest);
      if (!m || m.index !== 0) break;
      const frac = m[3] ?? "0";
      const ms = frac.length === 3 ? Number(frac) : frac.length === 2 ? Number(frac) * 10 : Number(frac) * 100;
      stamps.push((Number(m[1]) * 60 + Number(m[2])) * 1000 + ms);
      rest = rest.slice(m[0].length);
    }
    const line = rest.replace(WORD_STAMP, "").replace(/\s+/g, " ").trim();
    for (const timeMs of stamps) out.push({ timeMs, text: line });
  }
  // A positive offset shows the lines earlier.
  return out.map((l) => ({ ...l, timeMs: Math.max(0, l.timeMs - offset) })).sort((a, b) => a.timeMs - b.timeMs);
}

/** Index of the line being sung at `positionMs`: the last one that has started, -1 before the first. */
export function activeLine(lines: LyricLine[], positionMs: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].timeMs <= positionMs) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/** Unsynced lyrics as lines; runs of blank lines collapse to one stanza break. */
export function plainLines(text: string): string[] {
  const out: string[] = [];
  for (const l of text.split(/\r?\n/).map((s) => s.trim())) {
    if (l === "" && (out.length === 0 || out[out.length - 1] === "")) continue;
    out.push(l);
  }
  while (out.length && out[out.length - 1] === "") out.pop();
  return out;
}
