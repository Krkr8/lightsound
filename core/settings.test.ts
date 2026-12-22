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
    expect(s.get().bitrate).toBe(320);
  });

  it("empty or invalid JSON gives defaults", () => {
    for (const text of ["", "{", "{ not json", "[]", "null", "42"]) {
      expect(new SettingsStore(memoryIo(text)).get()).toEqual(DEFAULT_SETTINGS);
    }
  });

  it("partial file fills defaults", () => {
    const s = new SettingsStore(memoryIo('{"bitrate":96}')).get();
    expect(s.bitrate).toBe(96);
    expect(s.cache_size_mb).toBe(1024);
    expect(s.engine).toBe("browser");
  });

  it("wrong types fall back per key", () => {
    const s = new SettingsStore(memoryIo('{"bitrate":"loud","client_id":5,"device_name":"Desk"}')).get();
    expect(s.bitrate).toBe(DEFAULT_SETTINGS.bitrate);
    expect(s.client_id).toBeNull();
    expect(s.device_name).toBe("Desk");
  });

  it("update merges and writes once", () => {
    const io = memoryIo('{"bitrate":96}');
    const s = new SettingsStore(io);
    expect(s.update({ client_id: "abc" })).toEqual({ ...DEFAULT_SETTINGS, bitrate: 96, client_id: "abc" });
    expect(io.write).toHaveBeenCalledTimes(1);
    expect(new SettingsStore(io).get()).toEqual({ ...DEFAULT_SETTINGS, bitrate: 96, client_id: "abc" });
  });

  it("the cache limit is one of those offered", () => {
    expect(new SettingsStore(memoryIo('{"cache_size_mb":1024}')).get().disk_cache_mb).toBe(150);
    expect(new SettingsStore(memoryIo('{"disk_cache_mb":500}')).get().disk_cache_mb).toBe(500);
    for (const bad of ["7", "-1", '"300"', "1e12"]) expect(new SettingsStore(memoryIo(`{"disk_cache_mb":${bad}}`)).get().disk_cache_mb).toBe(150);
  });

  it("keeps 0.x snake_case keys", () => {
    const io = memoryIo();
    new SettingsStore(io).update({ device_name: "Desk" });
    const raw = JSON.parse(io.text ?? "");
    expect(raw.device_name).toBe("Desk");
    expect(raw.cache_size_mb).toBe(1024);
    expect(raw.volume).toBe(32767);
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
