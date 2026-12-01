/** An OAuth token as held in memory and in the token store. `expiresAt` is Unix seconds. */
export type Token = { access: string; refresh: string; expiresAt: number; scopes: string[] };
