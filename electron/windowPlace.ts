import type { WindowPlace } from "../core/settings";

interface Box { x: number; y: number; width: number; height: number }

export const MIN = { width: 900, height: 600 };
const FIRST = { width: 1280, height: 800 };

/** This much of the window has to be on a screen, or it couldn't be found again. */
const VISIBLE = 100;

/** Where the window opens: as it was left, unless that screen is gone or smaller now. */
export function openAt(saved: WindowPlace | null, screens: Box[]): { width: number; height: number; x?: number; y?: number } {
  if (!saved) return FIRST;
  const shared = (s: Box) => {
    const w = Math.min(saved.x + saved.width, s.x + s.width) - Math.max(saved.x, s.x);
    const h = Math.min(saved.y + saved.height, s.y + s.height) - Math.max(saved.y, s.y);
    return w >= VISIBLE && h >= VISIBLE ? w * h : 0;
  };
  const screen = [...screens].sort((a, b) => shared(b) - shared(a))[0];
  const on = screen && shared(screen) > 0;
  const room = screen ?? { width: saved.width, height: saved.height };
  const size = {
    width: Math.max(MIN.width, Math.min(saved.width, room.width)),
    height: Math.max(MIN.height, Math.min(saved.height, room.height)),
  };
  return on ? { ...size, x: saved.x, y: saved.y } : size;
}
