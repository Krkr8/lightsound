import { errors, OAuthError, TOKEN_URL } from "./oauth";
import type { Token, TokenKind, TokenStorage } from "./types";

export const REDIRECT_PORT = 8989;
export const REDIRECT_CALLBACK = `http://127.0.0.1:${REDIRECT_PORT}/callback`;
export const REDIRECT_LOGIN = `http://127.0.0.1:${REDIRECT_PORT}/login`;
/** The Spotify desktop Client ID (librespot's default), used for the metadata sign-in. */
export const METADATA_CLIENT_ID = "65b708073fc0480ea92a077233ca87bd";

export const SDK_SCOPES = ["streaming", "user-read-email", "user-read-private"];
export const SCOPES = [
  // The Web Playback SDK (the player engine) needs the first three.
  ...SDK_SCOPES,
  "playlist-read-private",
  "playlist-read-collaborative",
  "playlist-modify-private",
  "playlist-modify-public",
  "user-library-read",
  "user-library-modify",
  "user-follow-read",
  "user-follow-modify",
  "user-top-read",
  "user-read-recently-played",
  "user-read-playback-state",
  "user-modify-playback-state",
  "user-read-currently-playing",
];
export const METADATA_SCOPES = [
  "streaming",
  "user-read-playback-state",
  "user-modify-playback-state",
  "user-read-currently-playing",
  "app-remote-control",
];

type Fetch = typeof fetch;
/** Longer than other requests get: an answer that comes too late may hold the only copy of the new refresh token. */
export const TOKEN_MS = 30_000;
const nowSecs = () => Math.floor(Date.now() / 1000);

/** Scopes the Web Playback SDK wants that this token lacks. */
export function missingSdkScopes(t: Token): string[] {
  return SDK_SCOPES.filter((s) => !t.scopes.includes(s));
}

export function needsRefresh(t: Token, now = nowSecs()): boolean {
  return t.expiresAt - 60 < now;
}

export function mapTokenError(status: number, body: string): OAuthError {
  let code: unknown;
  try {
    code = (JSON.parse(body) as { error?: unknown }).error;
  } catch {
    /* not JSON */
  }
  if (code === "invalid_grant") return errors.revoked();
  return errors.http(`token endpoint returned ${status}`);
}

export async function tokenRequest(
  form: Record<string, string>,
  oldRefresh: string | null,
  oldScopes: string[],
  f: Fetch,
  now: number,
): Promise<Token> {
  let res: Response;
  let body: string;
  try {
    res = await f(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout(TOKEN_MS),
    });
    body = await res.text();
  } catch (e) {
    throw errors.http((e as Error).message);
  }
  if (res.status !== 200) throw mapTokenError(res.status, body);
  let j: { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string };
  try {
    j = JSON.parse(body);
  } catch (e) {
    throw errors.http((e as Error).message);
  }
  if (typeof j.access_token !== "string" || typeof j.expires_in !== "number") {
    throw errors.http("unexpected token response");
  }
  const refresh = j.refresh_token ?? oldRefresh;
  if (!refresh) throw errors.noRefreshToken();
  const scopes = j.scope ? j.scope.split(/\s+/).filter(Boolean) : oldScopes;
  return { access: j.access_token, refresh, expiresAt: now + j.expires_in, scopes };
}

export function refreshToken(clientId: string, refresh: string, oldScopes: string[] = [], f: Fetch = fetch, now = nowSecs()) {
  return tokenRequest({ grant_type: "refresh_token", refresh_token: refresh, client_id: clientId }, refresh, oldScopes, f, now);
}

export interface SignInOptions {
  clientId: string;
  scopes: string[];
  redirectPath: "/callback" | "/login";
  open(url: string): Promise<void>;
  cancel: AbortSignal;
  /** Test hooks. */
  port?: number;
  timeoutMs?: number;
  fetch?: Fetch;
}

export class NotSignedInError extends Error {
  constructor() {
    super("Not signed in.");
    this.name = "NotSignedInError";
  }
}

/** Hands out fresh access tokens, refreshing 60 s before expiry. */
export class Auth {
  private inflight = new Map<TokenKind, Promise<string>>();
  private revoked: Array<(kind: TokenKind) => void> = [];

  constructor(
    private readonly store: TokenStorage,
    private readonly clientId: (kind: TokenKind) => string | null,
    private readonly f: Fetch = fetch,
    private readonly now: () => number = nowSecs,
  ) {}

  onRevoked(cb: (kind: TokenKind) => void): void {
    this.revoked.push(cb);
  }

  /** `force` refreshes even when the stored token looks valid (after a 401). */
  accessToken(kind: TokenKind, force = false): Promise<string> {
    const t = this.store.load(kind);
    if (!t) return Promise.reject(new NotSignedInError());
    if (!force && !needsRefresh(t, this.now())) return Promise.resolve(t.access);
    let p = this.inflight.get(kind);
    if (!p) {
      p = this.refresh(kind, t).finally(() => this.inflight.delete(kind));
      this.inflight.set(kind, p);
    }
    return p;
  }

  private async refresh(kind: TokenKind, old: Token): Promise<string> {
    const id = this.clientId(kind);
    if (!id) throw errors.http("no Client ID is set");
    try {
      const t = await refreshToken(id, old.refresh, old.scopes, this.f, this.now());
      this.store.save(kind, t);
      return t.access;
    } catch (e) {
      if (e instanceof OAuthError && e.code === "revoked") {
        this.store.clear(kind);
        for (const cb of this.revoked) cb(kind);
      }
      throw e;
    }
  }
}
