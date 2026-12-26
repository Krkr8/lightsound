/**
 * Checks files signed with minisign, as Tauri signs updates (https://jedisct1.github.io/minisign/). Pure: the
 * caller brings the Ed25519 check. BLAKE2b is here because Electron's crypto doesn't have it.
 */

const IV = [
  0xf3bcc908, 0x6a09e667, 0x84caa73b, 0xbb67ae85, 0xfe94f82b, 0x3c6ef372, 0x5f1d36f1, 0xa54ff53a,
  0xade682d1, 0x510e527f, 0x2b3e6c1f, 0x9b05688c, 0xfb41bd6b, 0x1f83d9ab, 0x137e2179, 0x5be0cd19,
];
const SIGMA = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
  [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4],
  [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
  [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13],
  [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
  [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11],
  [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
  [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5],
  [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0],
].map((round) => Uint8Array.from(round, (word) => word * 2));
const TWO32 = 0x1_0000_0000;
const BLOCK = 128;

/** Mixes four words of the state `v` with two of the message `m`. Places count 32-bit halves, low half first. */
function mix(v: Uint32Array, m: Uint32Array, a: number, b: number, c: number, d: number, x: number, y: number): void {
  // a += b + x; d = (d ^ a) turned by 32 bits
  let low = v[a] + v[b] + m[x];
  let aHi = (v[a + 1] + v[b + 1] + m[x + 1] + ((low / TWO32) | 0)) >>> 0;
  let aLo = low >>> 0;
  let dLo = (v[d + 1] ^ aHi) >>> 0;
  let dHi = (v[d] ^ aLo) >>> 0;
  // c += d; b = (b ^ c) turned by 24
  low = v[c] + dLo;
  let cHi = (v[c + 1] + dHi + (low >= TWO32 ? 1 : 0)) >>> 0;
  let cLo = low >>> 0;
  let lo = v[b] ^ cLo;
  let hi = v[b + 1] ^ cHi;
  const bLo = ((lo >>> 24) | (hi << 8)) >>> 0;
  const bHi = ((hi >>> 24) | (lo << 8)) >>> 0;
  // a += b + y; d = (d ^ a) turned by 16
  low = aLo + bLo + m[y];
  aHi = (aHi + bHi + m[y + 1] + ((low / TWO32) | 0)) >>> 0;
  aLo = low >>> 0;
  lo = dLo ^ aLo;
  hi = dHi ^ aHi;
  dLo = ((lo >>> 16) | (hi << 16)) >>> 0;
  dHi = ((hi >>> 16) | (lo << 16)) >>> 0;
  // c += d; b = (b ^ c) turned by 63
  low = cLo + dLo;
  cHi = (cHi + dHi + (low >= TWO32 ? 1 : 0)) >>> 0;
  cLo = low >>> 0;
  lo = bLo ^ cLo;
  hi = bHi ^ cHi;
  v[a] = aLo;
  v[a + 1] = aHi;
  v[b] = (hi >>> 31) | (lo << 1);
  v[b + 1] = (lo >>> 31) | (hi << 1);
  v[c] = cLo;
  v[c + 1] = cHi;
  v[d] = dLo;
  v[d + 1] = dHi;
}

/** BLAKE2b-512, fed in pieces. For little-endian machines, which is all this app runs on. */
export class Blake2b {
  readonly #h = Uint32Array.from(IV);
  readonly #v = new Uint32Array(32);
  readonly #block = new Uint8Array(BLOCK);
  readonly #words = new Uint32Array(this.#block.buffer);
  #filled = 0;
  #length = 0;

  constructor() {
    this.#h[0] ^= 0x01010040; // 64 bytes out, no key
  }

  update(data: Uint8Array): this {
    let at = 0;
    while (at < data.length) {
      // The last block is hashed differently, so a full one waits until more follows.
      if (this.#filled === BLOCK) this.#compress(false);
      const part = data.subarray(at, at + BLOCK - this.#filled);
      this.#block.set(part, this.#filled);
      this.#filled += part.length;
      this.#length += part.length;
      at += part.length;
    }
    return this;
  }

  digest(): Uint8Array {
    this.#block.fill(0, this.#filled);
    this.#compress(true);
    return new Uint8Array(this.#h.buffer.slice(0));
  }

  #compress(last: boolean): void {
    const h = this.#h;
    const v = this.#v;
    const m = this.#words;
    v.set(h);
    v.set(IV, 16);
    v[24] ^= this.#length % TWO32;
    v[25] ^= this.#length / TWO32;
    if (last) {
      v[28] = ~v[28];
      v[29] = ~v[29];
    }
    for (let round = 0; round < 12; round++) {
      const s = SIGMA[round % 10];
      mix(v, m, 0, 8, 16, 24, s[0], s[1]);
      mix(v, m, 2, 10, 18, 26, s[2], s[3]);
      mix(v, m, 4, 12, 20, 28, s[4], s[5]);
      mix(v, m, 6, 14, 22, 30, s[6], s[7]);
      mix(v, m, 0, 10, 20, 30, s[8], s[9]);
      mix(v, m, 2, 12, 22, 24, s[10], s[11]);
      mix(v, m, 4, 14, 16, 26, s[12], s[13]);
      mix(v, m, 6, 8, 18, 28, s[14], s[15]);
    }
    for (let i = 0; i < 16; i++) h[i] ^= v[i] ^ v[i + 16];
    this.#filled = 0;
  }
}

const bytes = (base64: string): Uint8Array => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
/** Tauri wraps both the key and the signature file in another layer of base64. */
const unwrap = (text: string): string[] => {
  const t = text.trim();
  return (t.startsWith("untrusted comment:") ? t : new TextDecoder().decode(bytes(t))).split("\n").map((l) => l.trim());
};

export type Ed25519 = (message: Uint8Array, signature: Uint8Array, publicKey: Uint8Array) => boolean;

/** What the signer wrote next to the signature; signed too. Both are null where it says nothing. */
export interface Signed { file: string | null; version: string | null }

const bad = () => new Error("The signature doesn't match.");

/**
 * Checks the signature of a file whose BLAKE2b-512 is `digest`, and returns what the signer said about the
 * file. Throws when anything is wrong with it.
 */
export function verifyMinisign(digest: Uint8Array, signature: string, publicKey: string, ed25519: Ed25519): Signed {
  let key: Uint8Array;
  let sig: Uint8Array;
  let comment: string;
  let global: Uint8Array;
  try {
    key = bytes(unwrap(publicKey)[1]);
    const lines = unwrap(signature);
    sig = bytes(lines[1]);
    comment = /^trusted comment: (.*)$/.exec(lines[2])![1];
    global = bytes(lines[3]);
  } catch {
    throw bad();
  }
  // Two bytes name the method, eight the key. "ED": the BLAKE2b of the file is signed ("Ed", the file itself, is outdated).
  const same = (from: number, to: number) => key.slice(from, to).every((b, i) => b === sig[from + i]);
  if (key.length !== 42 || sig.length !== 74 || global.length !== 64 || String.fromCharCode(sig[0], sig[1]) !== "ED" || !same(2, 10)) throw bad();
  const own = key.subarray(10);
  const main = sig.subarray(10);
  if (!ed25519(digest, main, own)) throw bad();
  const said = new TextEncoder().encode(comment);
  const both = new Uint8Array(main.length + said.length);
  both.set(main);
  both.set(said, main.length);
  if (!ed25519(both, global, own)) throw bad();
  const field = (name: string) => comment.split("\t").find((f) => f.startsWith(`${name}:`))?.slice(name.length + 1) ?? null;
  return { file: field("file"), version: field("version") };
}
