import type { AuthStatus } from "./ipc";

/** The main window is shown once both logins exist; playback may still be (re)connecting. */
export function isSetUp(s: AuthStatus): boolean {
  return s.library && (s.streaming || s.streamingSaved);
}
