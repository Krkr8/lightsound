// The one place the UI talks to its backend. In the app, the preload script exposes
// `window.lightsound`; in the browser preview, `installMockTransport` supplies fake data.
type Args = Record<string, unknown>;
type Handler = (cmd: string, args: Args) => Promise<unknown>;

let mock: { handler: Handler; listeners: Map<string, Set<(payload: unknown) => void>> } | null = null;

const bridge = () => (typeof window === "undefined" ? undefined : window.lightsound);
const noBackend = () => Promise.reject(new Error("No backend"));

export function invoke<T>(cmd: string, args?: Args): Promise<T> {
  const b = bridge();
  if (b) return b.invoke(cmd, args) as Promise<T>;
  if (mock) return mock.handler(cmd, args ?? {}) as Promise<T>;
  return noBackend();
}

export function listen<T>(event: string, cb: (payload: T) => void): Promise<() => void> {
  const b = bridge();
  if (b) return Promise.resolve(b.listen(event, cb as (p: unknown) => void));
  if (mock) {
    const set = mock.listeners.get(event) ?? new Set();
    mock.listeners.set(event, set);
    const fn = cb as (p: unknown) => void;
    set.add(fn);
    return Promise.resolve(() => { set.delete(fn); });
  }
  return noBackend();
}

export function openExternal(url: string): Promise<void> {
  const b = bridge();
  if (b) return b.openExternal(url);
  if (mock) { window.open(url, "_blank", "noopener"); return Promise.resolve(); }
  return noBackend();
}

export function appVersion(): Promise<string> {
  const b = bridge();
  if (b) return b.version();
  if (mock) return Promise.resolve("1.0.0");
  return noBackend();
}

export function setFullscreen(on: boolean): Promise<void> {
  const b = bridge();
  if (b) return b.setFullscreen(on);
  if (mock) return Promise.resolve();
  return noBackend();
}

export function installMockTransport(handler: Handler): { emit(event: string, payload: unknown): void } {
  const state = { handler, listeners: new Map<string, Set<(payload: unknown) => void>>() };
  mock = state;
  return { emit: (event, payload) => state.listeners.get(event)?.forEach((fn) => fn(payload)) };
}

export function uninstallMockTransport(): void { mock = null; }
