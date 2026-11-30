import type { BrowserWindow } from "electron";
import type { SettingsStore } from "./core/settings";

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
