import { afterEach, describe, expect, it, vi } from "vitest";
import { Updater, detectPackageKind, friendlyUpdateError, hasPrivilegeTool, inertBackend, type UpdateBackend } from "./updater";

function backend(over: Partial<UpdateBackend> = {}): UpdateBackend {
  return {
    kind: "deb",
    check: vi.fn(async () => ({ available: true, version: "1.1.0", notes: "Fixes" })),
    download: vi.fn(async (p) => {
      p(10, 100);
      p(100, 100);
    }),
    quitAndInstall: vi.fn(),
    onError: (cb) => ((hooks.error = cb), () => void (hooks.error = null)),
    onQuit: (cb) => ((hooks.quit = cb), () => void (hooks.quit = null)),
    ...over,
  };
}
const hooks: { error: ((e: unknown) => void) | null; quit: (() => void) | null } = { error: null, quit: null };
afterEach(() => {
  vi.useRealTimers();
  hooks.error = hooks.quit = null;
});
/** Quits as soon as the installer starts, like the real app. */
const quitting = (over: Partial<UpdateBackend> = {}) => backend({ quitAndInstall: vi.fn(() => queueMicrotask(() => hooks.quit?.())), ...over });
function make(b: UpdateBackend, packaged = true, extra: { canElevate?: () => boolean; installTimeoutMs?: number } = {}) {
  const events: [string, unknown][] = [];
  const u = new Updater({ version: "1.0.0", packaged, backend: b, emit: (e, p) => void events.push([e, p]), ...extra });
  return { u, events };
}

describe("updater", () => {
  it("maps electron-updater info to UpdateInfo", async () => {
    const { u } = make(backend());
    expect(await u.check()).toEqual({
      current: "1.0.0",
      latest: "1.1.0",
      available: true,
      notes: "Fixes",
      pageUrl: "https://github.com/Krkr8/lightsound/releases",
      kind: "deb",
      canInstall: true,
    });
  });
  it("reports up to date and rpm kind", async () => {
    const { u } = make(backend({ kind: "rpm", check: async () => ({ available: false, version: "1.0.0", notes: null }) }));
    expect(await u.check()).toMatchObject({ available: false, latest: "1.0.0", kind: "rpm", canInstall: false });
  });
  it("cannot install an unknown package type", async () => {
    const { u } = make(backend({ kind: null }));
    expect(await u.check()).toMatchObject({ available: true, kind: null, canInstall: false });
    await expect(u.install()).rejects.toThrow(/by hand/);
  });
  it("progress events map to stages", async () => {
    const b = quitting();
    const { u, events } = make(b);
    await u.check();
    await u.install();
    expect(events.map(([, p]) => p)).toEqual([
      { stage: "downloading", downloaded: 0, total: 0 },
      { stage: "downloading", downloaded: 10, total: 100 },
      { stage: "downloading", downloaded: 100, total: 100 },
      { stage: "installing", downloaded: 100, total: 100 },
      { stage: "restarting", downloaded: 100, total: 100 },
    ]);
    expect(events.every(([e]) => e === "update-progress")).toBe(true);
    expect(b.quitAndInstall).toHaveBeenCalledTimes(1);
  });
  it("dev build (not packaged) cannot install", async () => {
    const b = backend();
    const { u } = make(b, false);
    expect(await u.check()).toEqual({
      current: "1.0.0",
      latest: "1.0.0",
      available: false,
      notes: null,
      pageUrl: "https://github.com/Krkr8/lightsound/releases",
      kind: null,
      canInstall: false,
    });
    expect(b.check).not.toHaveBeenCalled();
    await expect(u.install()).rejects.toThrow();
    expect(b.download).not.toHaveBeenCalled();
  });
  it("installing without a check first checks", async () => {
    const b = quitting();
    const { u } = make(b);
    await u.install();
    expect(b.check).toHaveBeenCalledTimes(1);
    expect(b.quitAndInstall).toHaveBeenCalled();
  });
  it("nothing to install when up to date", async () => {
    const b = backend({ check: async () => ({ available: false, version: "1.0.0", notes: null }) });
    const { u } = make(b);
    await expect(u.install()).rejects.toThrow(/up to date/i);
  });
  it("maps failures to plain messages", async () => {
    expect(friendlyUpdateError(new Error("net::ERR_INTERNET_DISCONNECTED"))).toMatch(/internet/i);
    expect(friendlyUpdateError(Object.assign(new Error("getaddrinfo ENOTFOUND github.com"), { code: "ENOTFOUND" }))).toMatch(/internet/i);
    expect(friendlyUpdateError(new Error("Command failed: pkexec ... exit code 126"))).toMatch(/cancel/i);
    expect(friendlyUpdateError(new Error("weird"))).toBe("weird");
    const { u } = make(backend({ check: async () => Promise.reject(new Error("net::ERR_NAME_NOT_RESOLVED")) }));
    await expect(u.check()).rejects.toThrow(/internet/i);
  });
  it("a failed install is reported, not restarted", async () => {
    const b = backend({ download: async () => Promise.reject(new Error("exit code 126")) });
    const { u } = make(b);
    await expect(u.install()).rejects.toThrow(/cancel/i);
    expect(b.quitAndInstall).not.toHaveBeenCalled();
  });

  it("an error after quitAndInstall rejects with a plain message", async () => {
    const b = backend({ quitAndInstall: vi.fn(() => queueMicrotask(() => hooks.error?.(new Error("Command failed: pkexec exit code 126")))) });
    const { u } = make(b);
    await expect(u.install()).rejects.toThrow("The update was cancelled.");
    expect(hooks.error).toBeNull();
    expect(hooks.quit).toBeNull();
  });
  it("other installer errors say what failed", async () => {
    const b = backend({ quitAndInstall: vi.fn(() => queueMicrotask(() => hooks.error?.(new Error("dpkg: broken")))) });
    const { u } = make(b);
    await expect(u.install()).rejects.toThrow("The update couldn't be installed (dpkg: broken).");
  });
  it("no quit within the timeout rejects", async () => {
    vi.useFakeTimers();
    const { u } = make(backend(), true, { installTimeoutMs: 60_000 });
    const p = u.install();
    const assertion = expect(p).rejects.toThrow(/couldn't be installed/);
    await vi.advanceTimersByTimeAsync(60_000);
    await assertion;
    expect(hooks.quit).toBeNull();
  });
  it("a normal quit resolves and cleans up", async () => {
    const { u } = make(quitting());
    await expect(u.install()).resolves.toBeUndefined();
    expect(hooks.error).toBeNull();
  });
  it("rejects a second install and check returns the last info meanwhile", async () => {
    const b = backend();
    const { u } = make(b);
    const first = await u.check();
    const p = u.install();
    await expect(u.install()).rejects.toThrow("An update is already being installed.");
    (b.check as ReturnType<typeof vi.fn>).mockClear();
    expect(await u.check()).toBe(first);
    expect(b.check).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(hooks.quit).not.toBeNull());
    hooks.quit!();
    await p;
  });
  it("can install again after a failed install", async () => {
    const failing = backend({ quitAndInstall: vi.fn(() => queueMicrotask(() => hooks.error?.(new Error("x")))) });
    const { u } = make(failing);
    await expect(u.install()).rejects.toThrow();
    await expect(u.install()).rejects.toThrow(/couldn't be installed/);
  });
  it("detects the package type", () => {
    expect(detectPackageKind(() => "deb\n")).toBe("deb");
    expect(detectPackageKind(() => " rpm ")).toBe("rpm");
    expect(detectPackageKind(() => "pacman")).toBeNull();
    expect(detectPackageKind(() => null)).toBeNull();
    expect(detectPackageKind(() => { throw new Error("ENOENT"); })).toBeNull();
  });
  it("finds pkexec or sudo on PATH", () => {
    expect(hasPrivilegeTool("/usr/bin:/bin", (f) => f === "/bin/sudo")).toBe(true);
    expect(hasPrivilegeTool("/usr/bin", (f) => f === "/usr/bin/pkexec")).toBe(true);
    expect(hasPrivilegeTool("/usr/bin", () => false)).toBe(false);
    expect(hasPrivilegeTool(undefined, () => true)).toBe(false);
  });
  it("cannot install without pkexec or sudo", async () => {
    const { u } = make(backend(), true, { canElevate: () => false });
    expect(await u.check()).toMatchObject({ available: true, kind: "deb", canInstall: false });
    await expect(u.install()).rejects.toThrow(/pkexec or sudo/);
  });
  it("the development backend does nothing", async () => {
    const b = inertBackend("1.0.0");
    expect(b.kind).toBeNull();
    expect(await b.check()).toEqual({ available: false, version: "1.0.0", notes: null });
    b.onError(() => {})();
    b.onQuit(() => {})();
  });
});
