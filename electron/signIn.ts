import { REDIRECT_PORT, tokenRequest, type SignInOptions } from "../core/auth";
import { authorizeUrl } from "../core/oauth";
import type { Token } from "../core/types";
import { newPkce, randomString, waitForCode } from "./oauthServer";

const nowSecs = () => Math.floor(Date.now() / 1000);

/** Browser OAuth with PKCE: opens consent, waits up to 3 minutes for the redirect, swaps the code. */
export async function signIn(opts: SignInOptions): Promise<Token> {
  const port = opts.port ?? REDIRECT_PORT;
  const redirect = `http://127.0.0.1:${port}${opts.redirectPath}`;
  const pkce = newPkce();
  const state = randomString(16);
  const url = authorizeUrl(opts.clientId, redirect, opts.scopes, pkce.challenge, state);
  // The browser opens only once the port is bound, so a busy port is reported first.
  const code = await waitForCode({
    port,
    path: opts.redirectPath,
    state,
    timeoutMs: opts.timeoutMs ?? 180_000,
    cancel: opts.cancel,
    onListening: () => {
      opts.open(url).catch(() => console.warn("could not open the browser for sign-in"));
    },
  });
  return tokenRequest(
    {
      grant_type: "authorization_code",
      code,
      redirect_uri: redirect,
      client_id: opts.clientId,
      code_verifier: pkce.verifier,
    },
    null,
    [],
    opts.fetch ?? fetch,
    nowSecs(),
  );
}
