/** An OAuth token as held in memory and in the token store. `expiresAt` is Unix seconds. */
export type Token = { access: string; refresh: string; expiresAt: number; scopes: string[] };

export type TokenKind = "webapi" | "metadata";

/** Where tokens live: an encrypted file on Linux (electron/tokens.ts), Credential Manager on Windows. */
export interface TokenStorage {
  load(kind: TokenKind): Token | null;
  save(kind: TokenKind, t: Token): void;
  clear(kind?: TokenKind): void;
}
