import type { BrowserWindow } from "electron";

/** Replaced by the real store in Task 6. */
export interface SettingsStore {
  get(): Record<string, unknown>;
}

export interface Ctx {
  emit(event: string, payload: unknown): void;
  settings: SettingsStore;
  window: BrowserWindow | null;
}

export type Command = (args: Record<string, unknown>, ctx: Ctx) => Promise<unknown>;

/** The only commands the interface may invoke. */
export const registry: Record<string, Command> = {
  get_settings: async (_args, ctx) => ctx.settings.get(),
};
