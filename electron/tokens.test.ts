import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Cipher, TokenStore } from "./tokens";
import type { Token } from "../core/types";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ls-tokens-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const xor = (available = true): Cipher => ({
  isAvailable: () => available,
  encrypt: (s) => Buffer.from(Buffer.from(s).map((b) => b ^ 0x5a)),
  decrypt: (b) => Buffer.from(b.map((x) => x ^ 0x5a)).toString(),
});
const tok = (a: string): Token => ({ access: a, refresh: "r-" + a, expiresAt: 100, scopes: ["s"] });

describe("TokenStore", () => {
  it("round-trips both kinds across instances and never writes plain text", () => {
    const s = new TokenStore(dir, xor());
    s.save("webapi", tok("SECRET-A"));
    s.save("metadata", tok("B"));
    const raw = readFileSync(join(dir, "tokens.bin"), "utf8");
    expect(raw).not.toContain("SECRET-A");
    expect(statSync(join(dir, "tokens.bin")).mode & 0o777).toBe(0o600);
    const again = new TokenStore(dir, xor());
    expect(again.load("webapi")).toEqual(tok("SECRET-A"));
    expect(again.load("metadata")).toEqual(tok("B"));
  });

  it("clears one kind or both", () => {
    const s = new TokenStore(dir, xor());
    s.save("webapi", tok("A"));
    s.save("metadata", tok("B"));
    s.clear("webapi");
    expect(new TokenStore(dir, xor()).load("webapi")).toBeNull();
    expect(new TokenStore(dir, xor()).load("metadata")).toEqual(tok("B"));
    s.clear();
    expect(new TokenStore(dir, xor()).load("metadata")).toBeNull();
  });

  it("keeps tokens in memory only when encryption is unavailable", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const s = new TokenStore(dir, xor(false));
    s.save("webapi", tok("A"));
    expect(s.load("webapi")).toEqual(tok("A"));
    expect(existsSync(join(dir, "tokens.bin"))).toBe(false);
    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toContain('"A"');
    warn.mockRestore();
  });

  it("treats a corrupt or foreign file as signed out", () => {
    new TokenStore(dir, xor()).save("webapi", tok("A"));
    const other: Cipher = { ...xor(), decrypt: () => { throw new Error("bad"); } };
    expect(new TokenStore(dir, other).load("webapi")).toBeNull();
  });
});
