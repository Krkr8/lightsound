/**
 * Header and lyrics colours taken from cover art, the way Spotify 1.2.95 colours its pages: the
 * cover's main colour at the top of the header, fading into a dark version of the same hue
 * (OKLCH lightness ≈ 0.325, measured from the reference app). Lyrics use that dark colour as the
 * background and a light tint of it for lines not yet sung.
 */
export type Rgb = [number, number, number];
type Oklch = [number, number, number]; // L 0..1, C, h degrees

const GREY: Rgb = [83, 83, 83];
const GREY_DARK: Rgb = [53, 53, 53];

// --- colour maths (sRGB ↔ OKLab) ---
const toLin = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLin = (c: number) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export function toOklch([r, g, b]: Rgb): Oklch {
  const [lr, lg, lb] = [toLin(r), toLin(g), toLin(b)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360];
}

function oklchToLinear([L, C, h]: Oklch): Rgb {
  const A = C * Math.cos((h * Math.PI) / 180);
  const B = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** OKLCH to sRGB, lowering chroma until the colour fits (keeps lightness and hue). */
function fromOklch([L, C, h]: Oklch): Rgb {
  let c = C;
  for (let i = 0; i < 24; i++) {
    const lin = oklchToLinear([L, c, h]);
    if (lin.every((v) => v >= -1e-4 && v <= 1 + 1e-4)) break;
    c *= 0.85;
  }
  return oklchToLinear([L, c, h]).map((v) => Math.round(Math.min(255, Math.max(0, fromLin(Math.min(1, Math.max(0, v))))))) as Rgb;
}

const css = ([r, g, b]: Rgb) => `rgb(${r}, ${g}, ${b})`;

/**
 * Main colour of an image (RGBA pixels): pixels are grouped by OKLCH hue in 30° buckets and
 * weighted by chroma², so vivid areas win over large dull ones (as in the reference app's choices);
 * near-black, near-white and transparent pixels are ignored. The heaviest bucket's average wins.
 * An image with no coloured pixels gives its average grey; no usable pixels gives null.
 */
export function dominantColor(px: Uint8ClampedArray): Rgb | null {
  const buckets = Array.from({ length: 12 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
  let grey = { n: 0, sum: 0 };
  for (let i = 0; i + 3 < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    const rgb: Rgb = [px[i], px[i + 1], px[i + 2]];
    const [L, C, h] = toOklch(rgb);
    if (L < 0.2 || L > 0.95) continue;
    grey = { n: grey.n + 1, sum: grey.sum + (rgb[0] + rgb[1] + rgb[2]) / 3 };
    if (C < 0.03) continue;
    const bk = buckets[Math.floor(h / 30) % 12];
    const w = C ** 4;
    bk.w += w; bk.r += rgb[0] * w; bk.g += rgb[1] * w; bk.b += rgb[2] * w;
  }
  const best = buckets.reduce((a, b) => (b.w > a.w ? b : a));
  if (best.w > 0) return [best.r / best.w, best.g / best.w, best.b / best.w].map(Math.round) as Rgb;
  if (grey.n === 0) return null;
  const avg = Math.round(grey.sum / grey.n);
  return [avg, avg, avg];
}

/** True for colours too dull to tint a page (the reference app shows its grey for those). */
const dull = (rgb: Rgb) => toOklch(rgb)[1] < 0.03;

/** Header colours: `bright` at the top, fading into `dark`. Grey when there is no colour. */
export function headerColors(rgb: Rgb | null): { bright: string; dark: string } {
  if (!rgb || dull(rgb)) return { bright: css(GREY), dark: css(GREY_DARK) };
  const [L, , h] = toOklch(rgb);
  // Reference brights sit at chroma ≈ 0.14 and lightness 0.42–0.69; darks at L 0.325.
  return {
    bright: css(fromOklch([Math.min(0.69, Math.max(0.42, L)), 0.14, h])),
    dark: css(fromOklch([0.325, 0.13, h])),
  };
}

/**
 * Lyrics view colours: background L ≈ 0.32, sung lines white. Upcoming lines sit at L 0.62 (darker
 * than the reference's 0.86) so the current line stands out clearly from the next one.
 */
export function lyricsPalette(rgb: Rgb | null): { background: string; active: string; inactive: string } {
  const colour = rgb && !dull(rgb);
  const h = colour ? toOklch(rgb)[2] : 0;
  return {
    background: colour ? css(fromOklch([0.325, 0.13, h])) : css(GREY_DARK),
    active: "rgb(255, 255, 255)",
    inactive: css(fromOklch([0.62, colour ? 0.1 : 0, h])),
  };
}

const cache = new Map<string, Promise<Rgb | null>>();

/** Main colour of the image at `url` (cached). Resolves to null if it can't be read. */
export function coverColor(url: string): Promise<Rgb | null> {
  let hit = cache.get(url);
  if (!hit) {
    hit = new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.decoding = "async";
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 32;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (!ctx) return resolve(null);
          ctx.drawImage(img, 0, 0, 32, 32);
          resolve(dominantColor(ctx.getImageData(0, 0, 32, 32).data));
        } catch {
          resolve(null); // tainted canvas (no CORS) or decode error
        }
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
    cache.set(url, hit);
  }
  return hit;
}
