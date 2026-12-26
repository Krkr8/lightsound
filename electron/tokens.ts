import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Token, TokenKind, TokenStorage } from "../core/types";

export type { TokenKind };

/** The encryption the store needs; Electron's `safeStorage` in the app, a stub in tests. */
export interface Cipher {
  isAvailable(): boolean;
  encrypt(plain: string): Buffer;
  decrypt(data: Buffer): string;
}

type Stored = Partial<Record<TokenKind, Token>>;

function valid(t: unknown): t is Token {
  const o = t as Record<string, unknown> | null;
  return (
    !!o &&
    typeof o.access === "string" &&
    typeof o.refresh === "string" &&
    typeof o.expiresAt === "number" &&
    Array.isArray(o.scopes)
  );
}

/**
 * Both tokens in one file, `<dir>/tokens.bin`, encrypted. Without working encryption nothing is
 * written: tokens then live in memory only until the app quits.
 */
export class TokenStore {
  private readonly file: string;
  private data: Stored = {};
  private warned = false;

  constructor(
    dir: string,
    private readonly cipher: Cipher,
  ) {
    this.file = join(dir, "tokens.bin");
    this.read();
  }

  private read(): void {
    try {
      if (!this.cipher.isAvailable()) return;
      const parsed = JSON.parse(this.cipher.decrypt(readFileSync(this.file))) as Record<string, unknown>;
      for (const k of ["webapi", "metadata"] as const) if (valid(parsed[k])) this.data[k] = parsed[k];
    } catch {
      /* missing, unreadable or from another machine: the user signs in again */
    }
  }

  private write(): void {
    if (!this.cipher.isAvailable()) {
      if (!this.warned) console.warn("Secure storage is unavailable; sign-in is kept in memory only.");
      this.warned = true;
      return;
    }
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, this.cipher.encrypt(JSON.stringify(this.data)), { mode: 0o600 });
      chmodSync(tmp, 0o600);
      renameSync(tmp, this.file);
    } catch (e) {
      console.warn("could not save tokens:", (e as Error).message);
    }
  }

  /** Whether sign-ins outlive the app. */
  kept(): boolean {
    return this.cipher.isAvailable();
  }

  load(kind: TokenKind): Token | null {
    const t = this.data[kind];
    return t ? { ...t, scopes: [...t.scopes] } : null;
  }

  save(kind: TokenKind, t: Token): void {
    this.data[kind] = { ...t, scopes: [...t.scopes] };
    this.write();
  }

  clear(kind?: TokenKind): void {
    if (kind) delete this.data[kind];
    else this.data = {};
    this.write();
  }
}
