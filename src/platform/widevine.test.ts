import { describe, expect, it } from "vitest";
import { WEBVIEW2_BRAND, checkWidevine, type UaData } from "./widevine";

const webview2 = (full = "158.0.4370.45"): UaData => ({
  brands: [{ brand: "Chromium", version: "158" }, { brand: WEBVIEW2_BRAND, version: "158" }],
  getHighEntropyValues: async () => ({ fullVersionList: [{ brand: WEBVIEW2_BRAND, version: full }] }),
});
const granted = async () => ({}) as MediaKeySystemAccess;
const refused = async (): Promise<MediaKeySystemAccess> => {
  throw new DOMException("Unsupported keySystem", "NotSupportedError");
};

describe("checkWidevine", () => {
  it("passes when WebView2 has Widevine", async () => {
    expect(await checkWidevine({ access: granted, uaData: webview2() })).toEqual({ ok: true });
  });

  it("widevine missing shows message with runtime version", async () => {
    expect(await checkWidevine({ access: refused, uaData: webview2() })).toEqual({
      ok: false,
      message: "This version of Microsoft Edge WebView2 (158.0.4370.45) can't play Spotify.",
    });
  });

  it("falls back to the short version when the full one is unavailable", async () => {
    const ua: UaData = { brands: [{ brand: WEBVIEW2_BRAND, version: "158" }] };
    const r = await checkWidevine({ access: refused, uaData: ua });
    expect(r).toEqual({ ok: false, message: "This version of Microsoft Edge WebView2 (158) can't play Spotify." });
  });

  it("asks for Widevine with an audio-capable configuration", async () => {
    let asked: [string, MediaKeySystemConfiguration[]] | null = null;
    await checkWidevine({
      access: async (ks, cfg) => {
        asked = [ks, cfg];
        return {} as MediaKeySystemAccess;
      },
      uaData: webview2(),
    });
    expect(asked![0]).toBe("com.widevine.alpha");
    expect(asked![1][0].audioCapabilities?.length).toBeGreaterThan(0);
  });

  it("does nothing outside WebView2 (the Linux app ships its own Widevine)", async () => {
    const chromium: UaData = { brands: [{ brand: "Chromium", version: "140" }] };
    expect(await checkWidevine({ access: refused, uaData: chromium })).toEqual({ ok: true });
    expect(await checkWidevine({ access: refused, uaData: undefined })).toEqual({ ok: true });
  });
});
