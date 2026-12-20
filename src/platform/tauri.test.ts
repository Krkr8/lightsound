import { describe, expect, it, vi } from "vitest";
import { createBackend, type DownloadEvent, type TauriDeps, withoutOrigin } from "./tauri";

const CLIENT = "0123456789abcdef0123456789abcdef";
const SDK = ["streaming", "user-read-email", "user-read-private"];
const pub = (access: string, scopes = SDK, expiresAt = 9e9) => ({ access, expiresAt, scopes });

/** A fake Rust side: records calls, answers like src-tauri does. */
function fakeDeps(
  o: { settings?: string | null; tokens?: Record<string, unknown>; access?: (a: Record<string, unknown>) => unknown; update?: TauriDeps["checkUpdate"] } = {},
) {
  const calls: [string, Record<string, unknown> | undefined][] = [];
  const tauriListeners = new Map<string, (p: unknown) => void>();
  const deps: TauriDeps = {
    invoke: (async (cmd: string, args?: Record<string, unknown>) => {
      calls.push([cmd, args]);
      switch (cmd) {
        case "settings_read":
          return o.settings === undefined ? JSON.stringify({ client_id: CLIENT }) : o.settings;
        case "settings_write":
          return null;
        case "token_get":
          return (o.tokens ?? {})[args!.kind as string] ?? null;
        case "token_access":
          if (o.access) return o.access(args!);
          return pub("fresh");
        case "sign_in":
          return pub("signed-in");
        default:
          return null;
      }
    }) as TauriDeps["invoke"],
    listen: async (event, cb) => {
      tauriListeners.set(event, cb);
      return () => tauriListeners.delete(event);
    },
    fetch: vi.fn(async () => new Response("{}")) as unknown as typeof fetch,
    openUrl: vi.fn(async () => {}),
    version: async () => "1.1.0",
    setFullscreen: vi.fn(async () => {}),
    relaunch: vi.fn(async () => {}),
    checkUpdate: o.update,
  };
  return { deps, calls, tauriListeners };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("Tauri backend", () => {
  it("invoke routes to the registry", async () => {
    const { deps } = fakeDeps();
    const b = await createBackend(deps);
    const s = (await b.invoke("get_settings")) as { client_id: string };
    expect(s.client_id).toBe(CLIENT);
    await expect(b.invoke("no_such_command")).rejects.toBe("Unknown command: no_such_command");
  });

  it("tokens.load never exposes refresh", async () => {
    const { deps } = fakeDeps({ tokens: { webapi: pub("w") } });
    const b = await createBackend(deps);
    const t = b.ctx.tokens.load("webapi")!;
    expect(t.refresh).toBe("");
    expect(t.access).toBe("w");
    expect(b.ctx.tokens.load("metadata")).toBeNull();
  });

  it("settings write goes through settings_write", async () => {
    const { deps, calls } = fakeDeps();
    const b = await createBackend(deps);
    await b.invoke("update_settings", { closeToTray: true });
    const w = calls.filter(([c]) => c === "settings_write");
    expect(w).toHaveLength(1);
    expect(JSON.parse(w[0][1]!.text as string).close_to_tray).toBe(true);
  });

  it("missing or broken settings give defaults", async () => {
    for (const text of [null, "", "{ broken"]) {
      const b = await createBackend(fakeDeps({ settings: text }).deps);
      expect(((await b.invoke("get_settings")) as { client_id: unknown }).client_id).toBeNull();
    }
  });

  it("listen receives emit", async () => {
    const { deps } = fakeDeps();
    const b = await createBackend(deps);
    const got: unknown[] = [];
    const off = b.listen("toast", (p) => got.push(p));
    b.ctx.emit("toast", 1);
    off();
    b.ctx.emit("toast", 2);
    expect(got).toEqual([1]);
  });

  it("a fresh cached token needs no IPC; an old one asks Rust with the Client ID", async () => {
    const { deps, calls } = fakeDeps({ tokens: { webapi: pub("cached") } });
    const b = await createBackend(deps);
    expect(await b.ctx.auth.accessToken("webapi")).toBe("cached");
    expect(calls.some(([c]) => c === "token_access")).toBe(false);
    expect(await b.ctx.auth.accessToken("webapi", true)).toBe("fresh");
    expect(calls.find(([c]) => c === "token_access")![1]).toEqual({ kind: "webapi", clientId: CLIENT, force: true });
    expect(b.ctx.tokens.load("webapi")!.access).toBe("fresh");
  });

  it("metadata refresh uses the metadata Client ID", async () => {
    const { deps, calls } = fakeDeps({ tokens: { metadata: pub("m", SDK, 0) } });
    const b = await createBackend(deps);
    await b.ctx.auth.accessToken("metadata");
    expect(calls.find(([c]) => c === "token_access")![1]!.clientId).toBe("65b708073fc0480ea92a077233ca87bd");
  });

  it("revoked library access clears the token and tells the page", async () => {
    const { deps } = fakeDeps({
      tokens: { webapi: pub("old", SDK, 0) },
      access: () => {
        throw { code: "revoked", message: "Your Spotify library access expired. Connect your library again." };
      },
    });
    const b = await createBackend(deps);
    const events: string[] = [];
    b.listen("auth-revoked", () => events.push("auth-revoked"));
    await expect(b.ctx.auth.accessToken("webapi")).rejects.toMatchObject({ name: "OAuthError", code: "revoked" });
    expect(events).toEqual(["auth-revoked"]);
    expect(b.ctx.tokens.load("webapi")).toBeNull();
  });

  it("not signed in in Rust is NotSignedInError, not an OAuthError", async () => {
    const { deps } = fakeDeps({
      tokens: { webapi: pub("old", SDK, 0) },
      access: () => {
        throw { code: "not-signed-in", message: "Not signed in." };
      },
    });
    const b = await createBackend(deps);
    await expect(b.ctx.auth.accessToken("webapi")).rejects.toMatchObject({ name: "NotSignedInError" });
  });

  it("a 0.x token without scopes is refreshed once at startup", async () => {
    const { deps, calls } = fakeDeps({ tokens: { webapi: pub("legacy", []) }, access: () => pub("new") });
    const b = await createBackend(deps);
    expect(calls.filter(([c]) => c === "token_access")).toHaveLength(1);
    expect(b.ctx.tokens.load("webapi")!.scopes).toEqual(SDK);
  });

  it("sign-in passes the kind and caches the public token", async () => {
    const { deps, calls } = fakeDeps({ tokens: {} });
    const b = await createBackend(deps);
    await b.invoke("connect_library");
    expect(calls.find(([c]) => c === "sign_in")![1]).toMatchObject({ kind: "webapi", clientId: CLIENT, redirectPath: "/callback" });
    expect(b.ctx.tokens.load("webapi")!.access).toBe("signed-in");
  });

  it("cancel_login cancels the Rust sign-in", async () => {
    const { deps, calls } = fakeDeps({ tokens: {} });
    let release!: () => void;
    deps.invoke = (async (cmd: string, args?: Record<string, unknown>) => {
      calls.push([cmd, args]);
      if (cmd === "sign_in") await new Promise<void>((r) => (release = r));
      if (cmd === "settings_read") return JSON.stringify({ client_id: CLIENT });
      return null;
    }) as TauriDeps["invoke"];
    const b = await createBackend(deps);
    const p = b.invoke("connect_library").catch(() => {});
    await flush();
    await b.invoke("cancel_login");
    expect(calls.some(([c]) => c === "sign_in_cancel")).toBe(true);
    release();
    await p;
  });

  it("log out clears both tokens in Rust", async () => {
    const { deps, calls } = fakeDeps({ tokens: { webapi: pub("w"), metadata: pub("m") } });
    const b = await createBackend(deps);
    await b.invoke("log_out");
    expect(calls.find(([c]) => c === "token_clear")).toEqual(["token_clear", { kind: null }]);
    expect(b.ctx.tokens.load("metadata")).toBeNull();
  });

  it("tray items run registry commands", async () => {
    const { deps, tauriListeners } = fakeDeps({ tokens: { webapi: pub("w") } });
    const b = await createBackend(deps);
    b.ctx.runtime.engineDeviceId = "dev";
    const got: unknown[] = [];
    b.listen("engine-command", (p) => got.push(p));
    tauriListeners.get("tray-command")!("toggle_play");
    await flush();
    expect(got).toEqual([{ op: "toggle" }]);
  });

  it("media updates go to Rust and flyout buttons come back", async () => {
    const { deps, calls, tauriListeners } = fakeDeps();
    const b = await createBackend(deps);
    const update = { metadata: null, playbackState: "none" as const, position: null };
    b.media!.update(update);
    await flush();
    expect(calls.find(([c]) => c === "media_update")).toEqual(["media_update", { update }]);
    const got: unknown[] = [];
    const off = b.media!.onAction((a) => got.push(a));
    tauriListeners.get("media-action")!({ action: "nexttrack" });
    off();
    tauriListeners.get("media-action")?.({ action: "previoustrack" });
    expect(got).toEqual([{ action: "nexttrack" }]);
  });

  it("waking the page goes to Rust", async () => {
    const { deps, calls } = fakeDeps();
    const b = await createBackend(deps);
    b.wakePage!(true);
    b.wakePage!(false);
    expect(calls.filter(([c]) => c === "page_wake")).toEqual([["page_wake", { on: true }], ["page_wake", { on: false }]]);
  });

  it("openExternal opens only http(s)", async () => {
    const { deps } = fakeDeps();
    const b = await createBackend(deps);
    await b.openExternal("https://example.com/x");
    await b.openExternal("file:///C:/Windows/notepad.exe");
    await b.openExternal("not a url");
    expect(deps.openUrl).toHaveBeenCalledTimes(1);
    expect(deps.openUrl).toHaveBeenCalledWith("https://example.com/x");
  });

  it("restart relaunches", async () => {
    vi.useFakeTimers();
    try {
      const { deps } = fakeDeps();
      const b = await createBackend(deps);
      b.ctx.restart();
      await vi.advanceTimersByTimeAsync(1000);
      expect(deps.relaunch).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Tauri updates", () => {
  /** What the updater plugin's check() hands back when a newer release exists. */
  function pending(o: { install?: () => Promise<void> } = {}) {
    return {
      version: "1.2.0",
      body: "Fixes.",
      download: vi.fn(async (on: (e: DownloadEvent) => void) => {
        on({ event: "Started", data: { contentLength: 100 } });
        on({ event: "Progress", data: { chunkLength: 40 } });
        on({ event: "Progress", data: { chunkLength: 60 } });
        on({ event: "Finished" });
      }),
      install: vi.fn(o.install ?? (async () => {})),
    };
  }

  it("a development build doesn't check", async () => {
    const b = await createBackend(fakeDeps().deps);
    expect(await b.invoke("check_update")).toMatchObject({ available: false, kind: null, canInstall: false, current: "1.1.0" });
  });

  it("an installed copy reports a newer release as installable", async () => {
    const b = await createBackend(fakeDeps({ update: async () => pending() }).deps);
    expect(await b.invoke("check_update")).toMatchObject({ available: true, latest: "1.2.0", notes: "Fixes.", kind: "nsis", canInstall: true });
  });

  it("no newer release means up to date", async () => {
    const b = await createBackend(fakeDeps({ update: async () => null }).deps);
    expect(await b.invoke("check_update")).toMatchObject({ available: false, latest: "1.1.0", kind: "nsis", canInstall: false });
  });

  it("install downloads with progress, runs the installer and relaunches", async () => {
    const u = pending();
    const { deps } = fakeDeps({ update: async () => u });
    const b = await createBackend(deps);
    const progress: unknown[] = [];
    b.listen("update-progress", (p) => progress.push(p));
    await b.invoke("check_update");
    await b.invoke("install_update");
    expect(progress).toEqual([
      { stage: "downloading", downloaded: 0, total: 0 },
      { stage: "downloading", downloaded: 0, total: 100 },
      { stage: "downloading", downloaded: 40, total: 100 },
      { stage: "downloading", downloaded: 100, total: 100 },
      { stage: "installing", downloaded: 100, total: 100 },
      { stage: "restarting", downloaded: 100, total: 100 },
    ]);
    expect(u.install).toHaveBeenCalledTimes(1);
    expect(deps.relaunch).toHaveBeenCalledTimes(1);
  });

  it("a failed install is reported and doesn't relaunch", async () => {
    const u = pending({ install: async () => Promise.reject(new Error("installer exited with code 2")) });
    const { deps } = fakeDeps({ update: async () => u });
    const b = await createBackend(deps);
    await b.invoke("check_update");
    await expect(b.invoke("install_update")).rejects.toMatch("The update couldn't be installed (installer exited with code 2).");
    expect(deps.relaunch).not.toHaveBeenCalled();
  });

  it("a failed check reads like the Linux one", async () => {
    const b = await createBackend(fakeDeps({ update: async () => Promise.reject(new Error("error sending request: ERR_NAME_NOT_RESOLVED")) }).deps);
    await expect(b.invoke("check_update")).rejects.toMatch("Couldn't reach GitHub");
  });
});

describe("withoutOrigin", () => {
  it("asks the HTTP plugin to leave the Origin header out and keeps the rest of the request", async () => {
    const seen: [unknown, RequestInit | undefined][] = [];
    const f = withoutOrigin((async (u: unknown, i?: RequestInit) => { seen.push([u, i]); return new Response("ok"); }) as typeof fetch);
    await f("https://x/a", { method: "POST", body: "b", headers: { Authorization: "Bearer t" } });
    await f("https://x/b");
    // The plugin removes the header when it is given an empty one.
    expect(seen[0]).toEqual(["https://x/a", { method: "POST", body: "b", headers: expect.any(Headers) }]);
    const headers = new Headers(seen[0][1]!.headers);
    expect([headers.get("Origin"), headers.get("Authorization")]).toEqual(["", "Bearer t"]);
    expect(new Headers(seen[1][1]!.headers).get("Origin")).toBe("");
  });
});
