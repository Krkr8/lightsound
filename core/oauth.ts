export const AUTHORIZE_URL = "https://accounts.spotify.com/authorize";
export const TOKEN_URL = "https://accounts.spotify.com/api/token";
export const APP_NAME = "LightSound";

export type OAuthCode =
  | "port-in-use"
  | "denied"
  | "state-mismatch"
  | "timeout"
  | "cancelled"
  | "http"
  | "no-refresh-token"
  | "revoked";

export class OAuthError extends Error {
  constructor(
    readonly code: OAuthCode,
    message: string,
  ) {
    super(message);
    this.name = "OAuthError";
  }
}

export const errors = {
  portInUse: (p: number) => new OAuthError("port-in-use", `Port ${p} is in use by another program. Close it and try again.`),
  denied: (e: string) => new OAuthError("denied", `Spotify sign-in was cancelled (${e}).`),
  stateMismatch: () => new OAuthError("state-mismatch", "The sign-in response did not match this request. Try again."),
  timeout: () =>
    new OAuthError(
      "timeout",
      'Sign-in timed out. If Spotify showed "redirect_uri: Not matching configuration", the redirect URI in your Spotify app doesn\'t exactly match. Fix it and try again.',
    ),
  cancelled: () => new OAuthError("cancelled", "Sign-in cancelled."),
  http: (m: string) => new OAuthError("http", `Sign-in failed: ${m}`),
  noRefreshToken: () => new OAuthError("no-refresh-token", "Spotify did not return a refresh token."),
  revoked: () => new OAuthError("revoked", "Your Spotify library access expired. Connect your library again."),
};

export function authorizeUrl(clientId: string, redirect: string, scopes: string[], challenge: string, state: string): string {
  const u = new URL(AUTHORIZE_URL);
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("redirect_uri", redirect);
  u.searchParams.set("code_challenge_method", "S256");
  u.searchParams.set("code_challenge", challenge);
  u.searchParams.set("scope", scopes.join(" "));
  u.searchParams.set("state", state);
  return u.toString();
}

/** Extracts the authorization code from the redirect's request target (path and query). */
export function parseCallback(target: string, expectedState: string): string {
  let u: URL;
  try {
    u = new URL(target, "http://localhost");
  } catch (e) {
    throw errors.http((e as Error).message);
  }
  if (u.searchParams.get("state") !== expectedState) throw errors.stateMismatch();
  const err = u.searchParams.get("error");
  if (err) throw errors.denied(err);
  const code = u.searchParams.get("code");
  if (!code) throw errors.http("no code in redirect");
  return code;
}
