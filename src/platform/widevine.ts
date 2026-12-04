// WebView2's Widevine support is undocumented (it worked in our tests, but Microsoft could drop
// it). Without it Spotify's player never starts, so say so plainly instead of showing a player
// that does nothing.

export const WEBVIEW2_BRAND = "Microsoft Edge WebView2";

type Brand = { brand: string; version: string };
/** The parts of `navigator.userAgentData` we read. */
export interface UaData {
  brands: Brand[];
  getHighEntropyValues?(hints: string[]): Promise<{ fullVersionList?: Brand[] }>;
}

type Access = (keySystem: string, config: MediaKeySystemConfiguration[]) => Promise<MediaKeySystemAccess>;

// What Spotify's player asks for: encrypted audio.
const CONFIG: MediaKeySystemConfiguration[] = [
  { initDataTypes: ["cenc"], audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"' }] },
];

export async function checkWidevine(
  o: { access?: Access; uaData?: UaData } = {},
): Promise<{ ok: true } | { ok: false; message: string }> {
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  const uaData = "uaData" in o ? o.uaData : (nav as Navigator & { userAgentData?: UaData } | undefined)?.userAgentData;
  const brand = uaData?.brands.find((b) => b.brand === WEBVIEW2_BRAND);
  if (!brand) return { ok: true };
  const access = o.access ?? ((ks, cfg) => nav!.requestMediaKeySystemAccess(ks, cfg));
  try {
    await access("com.widevine.alpha", CONFIG);
    return { ok: true };
  } catch {
    let version = brand.version;
    try {
      const full = await uaData!.getHighEntropyValues?.(["fullVersionList"]);
      version = full?.fullVersionList?.find((b) => b.brand === WEBVIEW2_BRAND)?.version ?? version;
    } catch {
      /* keep the short version */
    }
    return { ok: false, message: `This version of Microsoft Edge WebView2 (${version}) can't play Spotify.` };
  }
}
