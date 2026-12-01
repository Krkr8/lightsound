import type { AuthStatus } from "./ipc";

/** The main window is shown once the library is connected (the player uses the same login). */
export function isSetUp(s: AuthStatus): boolean {
  return s.library;
}
