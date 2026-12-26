import { createHash, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Blake2b, verifyMinisign, type Ed25519 } from "../core/minisign";
import tauri from "../src-tauri/tauri.conf.json";
import { NOT_SIGNED, verifyUpdate } from "./verifyUpdate";

const b64 = (...parts: (string | Uint8Array)[]) => Buffer.concat(parts.map((p) => Buffer.from(p))).toString("base64");
const KEY_ID = Buffer.from("throwawy");
function newKey() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = publicKey.export({ type: "spki", format: "der" }).subarray(12);
  return { privateKey, text: b64(`untrusted comment: minisign public key\n${b64("Ed", KEY_ID, raw)}\n`) };
}
/** What `tauri signer sign --app-version` writes. */
function signed(file: Uint8Array, key: KeyObject, comment: string, method = "ED") {
  const digest = method === "ED" ? createHash("blake2b512").update(file).digest() : file;
  const main = sign(null, digest, key);
  const all = sign(null, Buffer.concat([main, Buffer.from(comment)]), key);
  return b64(`untrusted comment: signature from tauri secret key\n${b64(method, KEY_ID, main)}\ntrusted comment: ${comment}\n${b64(all)}\n`);
}

describe("BLAKE2b", () => {
  it("gives the same as OpenSSL, however the data is cut", () => {
    for (const size of [0, 1, 127, 128, 129, 256, 1000, 70_001]) {
      const data = Buffer.from(Array.from({ length: size }, (_, i) => (i * 31 + (i >> 7)) & 255));
      const h = new Blake2b();
      for (let i = 0, n = 1; i < size; i += n, n = (n * 7) % 301) h.update(data.subarray(i, i + n));
      expect(Buffer.from(h.digest()).toString("hex")).toBe(createHash("blake2b512").update(data).digest("hex"));
    }
  });
});

describe("LightSound's key", () => {
  it("accepts the published 1.4.0 installer's signature", () => {
    const ed25519: Ed25519 = (message, signature, key) =>
      verify(null, message, createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), key]), format: "der", type: "spki" }), signature);
    // BLAKE2b-512 of LightSound_1.4.0_x64-setup.exe, and the .sig next to it on GitHub.
    const digest = Buffer.from("f126c9c61e94d3689a95925174330344e1e62c822dddfe26b5d9853f3425a001b80e9c1ac19386ee2147c5cda10e8e46c6f97b3153ec259b096bb68afeb4898d", "hex");
    const signature = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVSdXk5Tk8rVEN2OENsOVgwVUZTbE5CMHkrUnlkWEZjSWJ3WW52T3hMZmhaVEdnSW9XMkJuMDVPTTdoMXdXSmptSDdtd2JWc3JmZGhFcTA5VjRXbVpuT0k0ME11WGlnQWdBPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4MTAzODM2CWZpbGU6TGlnaHRTb3VuZF8xLjQuMF94NjQtc2V0dXAuZXhlCXZlcnNpb246MS40LjAKMm5UVUR2S1h0T2ZicHFoUHp2QjZHUW9hRTA0ekZmaGhFdG5aajQ0S3F1V3lvSnpZbU91SXRaVy83T05LT3l4Vi9VdGppNUNiekh1QkVadHVsVktHQ0E9PQo=";
    const { pubkey } = tauri.plugins.updater;
    expect(verifyMinisign(digest, signature, pubkey, ed25519)).toEqual({ file: "LightSound_1.4.0_x64-setup.exe", version: "1.4.0" });
    digest[0] ^= 1;
    expect(() => verifyMinisign(digest, signature, pubkey, ed25519)).toThrow("doesn't match");
  });
});

describe("a downloaded package", () => {
  const NAME = "light-sound-1.5.0.x86_64.rpm";
  const COMMENT = `timestamp:1\tfile:${NAME}\tversion:1.5.0`;
  const data = Buffer.from("a package".repeat(50));
  const key = newKey();
  let dir: string;
  let path: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ls-update-"));
    path = join(dir, NAME);
    writeFileSync(path, data);
  });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });
  const check = (answer: Response, version = "1.5.0") => {
    const get = vi.fn(async (_url: string) => answer);
    return { get, done: verifyUpdate(path, version, key.text, get as unknown as typeof fetch) };
  };

  it("passes when it is signed for this version", async () => {
    const { get, done } = check(new Response(signed(data, key.privateKey, COMMENT)));
    await done;
    expect(get.mock.calls[0][0]).toBe(`https://github.com/Krkr8/lightsound/releases/download/v1.5.0/${NAME}.sig`);
  });

  it("is refused without a signature, or with one for something else", async () => {
    const other = Buffer.from(data);
    other[3] ^= 1;
    const refused: Response[] = [
      new Response("Not Found", { status: 404 }),
      new Response(""),
      new Response("<html>"),
      new Response(signed(other, key.privateKey, COMMENT)),
      new Response(signed(data, newKey().privateKey, COMMENT)),
      new Response(signed(data, key.privateKey, COMMENT, "Ed")),
      // An old package offered as a new one, or a package under another name.
      new Response(signed(data, key.privateKey, COMMENT.replace("version:1.5.0", "version:1.4.0"))),
      new Response(signed(data, key.privateKey, COMMENT.replace("light-sound", "other"))),
      new Response(signed(data, key.privateKey, "timestamp:1")),
      // The comment was changed after signing.
      new Response(b64(Buffer.from(signed(data, key.privateKey, COMMENT.replace("version:1.5", "version:1.4")), "base64").toString().replace("version:1.4", "version:1.5"))),
    ];
    for (const answer of refused) await expect(check(answer).done).rejects.toThrow(NOT_SIGNED);
  });

  it("says when GitHub has trouble", async () => {
    await expect(check(new Response("", { status: 503 })).done).rejects.toThrow("GitHub has a problem right now (503).");
  });
});
