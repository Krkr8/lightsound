/** Permissions the app needs: Widevine (EME) anywhere, fullscreen and copying text only for our own page. */
export function allowPermission(permission: string, requestingOrigin: string, appOrigin: string): boolean {
  if (permission === "mediaKeySystem") return true;
  if (permission === "fullscreen" || permission === "clipboard-sanitized-write") return requestingOrigin === appOrigin;
  return false;
}

/** Plain-language message for a startup failure. */
export function startupFailureMessage(err: unknown): string {
  const detail = err instanceof Error ? err.message : String(err);
  return `LightSound could not start.\n\n${detail}\n\nPlease try again. If it keeps happening, check your internet connection.`;
}
