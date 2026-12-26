import { describe, expect, it, vi } from "vitest";
import { cleanDeviceName, DEFAULT_SETTINGS, MAX_DEVICE_NAME, SettingsStore, type SettingsIo } from "./settings";

function memoryIo(text: string | null = null) {
  const io = { text, read: () => io.text, write: vi.fn((t: string) => void (io.text = t)) };
  return io satisfies SettingsIo;
}

describe("SettingsStore", () => {
  it("missing file gives defaults", () => {
    const s = new SettingsStore(memoryIo(null));
    expect(s.get()).toEqual(DEFAULT_SETTINGS);
    expect(s.get().volume).toBe(32767);
  });

  it("empty or invalid JSON gives defaults", () => {
    for (const text of ["", "{", "{ not json", "[]", "null", "42"]) {
      expect(new SettingsStore(memoryIo(text)).get()).toEqual(DEFAULT_SETTINGS);
    }
  });

  it("partial file fills defaults", () => {
    const s = new SettingsStore(memoryIo('{"volume":96}')).get();
    expect(s).toEqual({ ...DEFAULT_SETTINGS, volume: 96 });
  });

  it("wrong types fall back per key", () => {
    const s = new SettingsStore(memoryIo('{"volume":"loud","client_id":5,"device_name":"Desk","limits":7,"window":"big"}')).get();
    expect(s).toEqual({ ...DEFAULT_SETTINGS, device_name: "Desk" });
  });

  it("update merges and writes once", () => {
    const io = memoryIo('{"volume":96}');
    const s = new SettingsStore(io);
    expect(s.update({ client_id: "abc" })).toEqual({ ...DEFAULT_SETTINGS, volume: 96, client_id: "abc" });
    expect(io.write).toHaveBeenCalledTimes(1);
    expect(new SettingsStore(io).get()).toEqual({ ...DEFAULT_SETTINGS, volume: 96, client_id: "abc" });
  });

  it("the cache limit is one of those offered", () => {
    expect(new SettingsStore(memoryIo('{"disk_cache_mb":500}')).get().disk_cache_mb).toBe(500);
    for (const bad of ["7", "-1", '"300"', "1e12"]) expect(new SettingsStore(memoryIo(`{"disk_cache_mb":${bad}}`)).get().disk_cache_mb).toBe(150);
  });

  it("reads 0.x files and drops what nothing uses any more", () => {
    const io = memoryIo('{"client_id":"abc","bitrate":320,"normalisation":false,"cache_size_mb":1024,"engine":"librespot"}');
    new SettingsStore(io).update({ device_name: "Desk" });
    expect(JSON.parse(io.text ?? "")).toEqual({ ...DEFAULT_SETTINGS, client_id: "abc", device_name: "Desk" });
  });

  it("keeps limits and the window's place, if they make sense", () => {
    const read = (o: object) => new SettingsStore(memoryIo(JSON.stringify(o))).get();
    const window = { x: -10, y: 0, width: 1000, height: 700, maximized: true };
    expect(read({ window, limits: { search: 5, bad: "x" } })).toMatchObject({ window, limits: { search: 5 } });
    expect(read({ window: { ...window, width: null } }).window).toBeNull();
  });
});

describe("device names", () => {
  it("cleans names", () => {
    expect(cleanDeviceName("  Desk  ")).toEqual({ ok: true, value: "Desk" });
    expect(cleanDeviceName("   ")).toEqual({ ok: true, value: null });
    expect(cleanDeviceName("a\nb")).toEqual({ ok: false, error: "The device name can't contain line breaks or tabs." });
    expect(cleanDeviceName("a\tb").ok).toBe(false);
    expect(cleanDeviceName("x".repeat(MAX_DEVICE_NAME + 1))).toEqual({
      ok: false,
      error: "Keep the device name to 64 characters or fewer.",
    });
    const e = cleanDeviceName("é".repeat(MAX_DEVICE_NAME));
    expect(e.ok && e.value && [...e.value].length).toBe(MAX_DEVICE_NAME);
  });
});
