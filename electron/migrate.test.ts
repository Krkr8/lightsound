import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { migrateFromLegacy, shouldMigrate } from "./migrate";
import { SettingsStore } from "../core/settings";
import { fileSettingsIo, settingsFilePath } from "./settingsFile";
import type { Token } from "../core/types";

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "ls-migrate-"));
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

function fakes(secret: string | null | Error) {
  const saved: Array<[string, Token]> = [];
  const removed: string[] = [];
  const calls: string[][] = [];
  const io = {
    secretTool: async (args: string[]) => {
      calls.push(args);
      if (secret instanceof Error) throw secret;
      return secret;
    },
    rmrf: async (p: string) => void removed.push(p),
  };
  const tokens = { save: (k: "webapi" | "metadata", t: Token) => void saved.push([k, t]) };
  return { io, tokens, saved, removed, calls };
}

const legacy = JSON.stringify({ access: "A", refresh: "R", expires_at: 1700000000, scopes: ["x", "y"] });

describe("migrateFromLegacy", () => {
  it("migrates the keyring token once", async () => {
    const f = fakes(legacy);
    const settings = new SettingsStore(fileSettingsIo(settingsFilePath(base)));
    expect(await migrateFromLegacy(f.io, f.tokens, settings, "/cache")).toBe("migrated");
    expect(f.calls).toEqual([["lookup", "service", "lightsound", "username", "webapi"]]);
    expect(f.saved).toEqual([["webapi", { access: "A", refresh: "R", expiresAt: 1700000000, scopes: ["x", "y"] }]]);
    expect(f.removed).toEqual([join("/cache", "engine-profile")]);
    expect(settings.get().migrated_from_legacy).toBe(true);

    expect(await migrateFromLegacy(f.io, f.tokens, settings, "/cache")).toBe("none");
    expect(f.calls.length).toBe(1);
    expect(f.saved.length).toBe(1);
  });

  it("missing keyring entry falls back to sign-in", async () => {
    for (const secret of [null, "", "not json", '{"access":"A"}']) {
      const f = fakes(secret);
      const settings = new SettingsStore(fileSettingsIo(settingsFilePath(base)));
      expect(await migrateFromLegacy(f.io, f.tokens, settings, "/cache")).toBe("none");
      expect(f.saved).toEqual([]);
      expect(f.removed).toEqual([]);
      expect(settings.get().migrated_from_legacy).toBe(true);
    }
  });

  it("none sets the flag", async () => {
    const f = fakes(null);
    const settings = new SettingsStore(fileSettingsIo(settingsFilePath(base)));
    expect(await migrateFromLegacy(f.io, f.tokens, settings, "/cache")).toBe("none");
    expect(settings.get().migrated_from_legacy).toBe(true);
    await migrateFromLegacy(f.io, f.tokens, settings, "/cache");
    expect(f.calls.length).toBe(1);
  });

  it("skips when a token is already stored", async () => {
    const f = fakes(legacy);
    const tokens = { ...f.tokens, load: () => ({ access: "x", refresh: "y", expiresAt: 1, scopes: [] }) };
    const settings = new SettingsStore(fileSettingsIo(settingsFilePath(base)));
    expect(await migrateFromLegacy(f.io, tokens, settings, "/cache")).toBe("none");
    expect(f.calls).toEqual([]);
    expect(f.saved).toEqual([]);
  });

  it("skips when the flag is set", async () => {
    const f = fakes(legacy);
    const settings = new SettingsStore(fileSettingsIo(settingsFilePath(base)));
    settings.update({ migrated_from_legacy: true });
    expect(await migrateFromLegacy(f.io, f.tokens, settings, "/cache")).toBe("none");
    expect(f.calls).toEqual([]);
  });

  it("shouldMigrate is true only for a first launch without a token", () => {
    expect(shouldMigrate(false, false)).toBe(true);
    expect(shouldMigrate(true, false)).toBe(false);
    expect(shouldMigrate(false, true)).toBe(false);
  });

  it("secret-tool timeout returns failed", async () => {
    const f = fakes(legacy);
    f.io.secretTool = () => new Promise(() => {});
    const settings = new SettingsStore(fileSettingsIo(settingsFilePath(base)));
    expect(await migrateFromLegacy(f.io, f.tokens, settings, "/cache", 20)).toBe("failed");
    expect(settings.get().migrated_from_legacy).toBe(false);
  });

  it("a failing secret-tool gives failed without partial state", async () => {
    const f = fakes(new Error("boom"));
    const settings = new SettingsStore(fileSettingsIo(settingsFilePath(base)));
    expect(await migrateFromLegacy(f.io, f.tokens, settings, "/cache")).toBe("failed");
    expect(f.saved).toEqual([]);
    expect(settings.get().migrated_from_legacy).toBe(false);
  });

  it("a failing rmrf is not fatal", async () => {
    const f = fakes(legacy);
    f.io.rmrf = async () => {
      throw new Error("busy");
    };
    const settings = new SettingsStore(fileSettingsIo(settingsFilePath(base)));
    expect(await migrateFromLegacy(f.io, f.tokens, settings, "/cache")).toBe("migrated");
    expect(f.saved.length).toBe(1);
    expect(settings.get().migrated_from_legacy).toBe(true);
  });

  it("a failing flag write still reports migrated", async () => {
    const f = fakes(legacy);
    const settings = new SettingsStore(fileSettingsIo(settingsFilePath(base)));
    vi.spyOn(settings, "update").mockImplementation(() => {
      throw new Error("read-only");
    });
    expect(await migrateFromLegacy(f.io, f.tokens, settings, "/cache")).toBe("migrated");
    expect(f.saved.length).toBe(1);
  });

  it("a rejecting async token save gives failed and no flag", async () => {
    const f = fakes(legacy);
    const tokens = { save: async () => Promise.reject(new Error("keyring locked")) };
    const settings = new SettingsStore(fileSettingsIo(settingsFilePath(base)));
    expect(await migrateFromLegacy(f.io, tokens, settings, "/cache")).toBe("failed");
    expect(f.removed).toEqual([]);
    expect(settings.get().migrated_from_legacy).toBe(false);
  });
});
