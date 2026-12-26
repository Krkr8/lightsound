import { createPublicKey, verify } from "node:crypto";
import { createReadStream } from "node:fs";
import { basename } from "node:path";
import { Blake2b, verifyMinisign, type Ed25519 } from "../core/minisign";
import { RELEASES_URL } from "../core/updater";

/** The DER header of an Ed25519 public key; the 32 bytes of the key follow. */
const ED25519_DER = Buffer.from("302a300506032b6570032100", "hex");
const ed25519: Ed25519 = (message, signature, key) =>
  verify(null, message, createPublicKey({ key: Buffer.concat([ED25519_DER, key]), format: "der", type: "spki" }), signature);

export const NOT_SIGNED = "The update isn't signed by LightSound, so it wasn't installed. Please report this on GitHub.";

/** Read piece by piece, so the app stays usable: a package is about 100 MB. */
async function hash(path: string): Promise<Uint8Array> {
  const h = new Blake2b();
  for await (const piece of createReadStream(path)) h.update(piece as Buffer);
  return h.digest();
}

/**
 * Throws unless the downloaded package was signed with LightSound's key, for this version. The updater's own
 * check compares it with a checksum from the same release, which whoever can replace the package can replace too.
 * The version stops an old signed package from being offered as a new one.
 */
export async function verifyUpdate(path: string, version: string, publicKey: string, get: typeof fetch = fetch): Promise<void> {
  const name = basename(path);
  const r = await get(`${RELEASES_URL}/download/v${version}/${name}.sig`, { signal: AbortSignal.timeout(30_000) });
  if (r.status >= 500) throw new Error(`GitHub has a problem right now (${r.status}). Try again in a moment.`);
  if (!r.ok) throw new Error(NOT_SIGNED);
  const signature = await r.text();
  const digest = await hash(path);
  try {
    const signed = verifyMinisign(digest, signature, publicKey, ed25519);
    if (signed.version !== version || signed.file !== name) throw new Error(`signed for ${signed.file} ${signed.version}`);
  } catch (e) {
    throw new Error(NOT_SIGNED, { cause: e });
  }
}
