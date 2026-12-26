// A small driver over the DevTools protocol: enough to click through the preview like a user.
import { inject } from "vitest";

type Json = Record<string, unknown>;
type Mods = { ctrl?: boolean; shift?: boolean; alt?: boolean };
/** A CSS selector, or one plus the text or label the element must have. */
export type Target = string | [css: string, text: string];

const KEYS: Record<string, [code: string, vk: number, text?: string]> = {
  Tab: ["Tab", 9], Enter: ["Enter", 13, "\r"], Escape: ["Escape", 27], " ": ["Space", 32, " "],
  ArrowUp: ["ArrowUp", 38], ArrowDown: ["ArrowDown", 40], ArrowLeft: ["ArrowLeft", 37], ArrowRight: ["ArrowRight", 39],
  Home: ["Home", 36], End: ["End", 35], PageUp: ["PageUp", 33], PageDown: ["PageDown", 34], a: ["KeyA", 65],
};
const bits = (m: Mods) => (m.alt ? 1 : 0) | (m.ctrl ? 2 : 0) | (m.shift ? 8 : 0);
/** Only a failing test waits this long; a busy computer can need it. */
const PATIENCE = 15_000;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs in the page. Visible elements only; an exact text or label wins over one that contains it. */
const FIND = `(css, text) => {
  const seen = [...document.querySelectorAll(css)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
  if (text === null) return seen;
  const says = (e) => [(e.getAttribute("aria-label") ?? ""), (e.textContent ?? "").replace(/\\s+/g, " ").trim()];
  const exact = seen.filter((e) => says(e).includes(text));
  return exact.length ? exact : seen.filter((e) => says(e).some((s) => s.includes(text)));
}`;

export class Page {
  /** Uncaught errors and console.error lines. */
  readonly errors: string[] = [];
  #id = 0;
  #wait = new Map<number, { ok: (v: Json) => void; fail: (e: Error) => void }>();
  #session = "";
  #context = "";

  private constructor(private readonly ws: WebSocket) {
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data)) as { id?: number; method?: string; params?: Json; result?: Json; error?: { message: string } };
      if (m.id) {
        const w = this.#wait.get(m.id);
        this.#wait.delete(m.id);
        if (m.error) w?.fail(new Error(m.error.message));
        else w?.ok(m.result ?? {});
      } else if (m.method === "Runtime.exceptionThrown") {
        const d = (m.params as { exceptionDetails: { text: string; exception?: { description?: string } } }).exceptionDetails;
        this.errors.push(d.exception?.description ?? d.text);
      } else if (m.method === "Runtime.consoleAPICalled" && m.params?.type === "error") {
        this.errors.push((m.params.args as { value?: unknown; description?: string }[]).map((a) => a.value ?? a.description).join(" "));
      }
    };
  }

  /** Opens the preview with these query flags (see src/dev/preview.ts) in a profile of its own. */
  static async open(query = "", size = { width: 1400, height: 900 }): Promise<Page> {
    const ws = new WebSocket(inject("devtools"));
    await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
    const p = new Page(ws);
    p.#context = (await p.send("Target.createBrowserContext")).browserContextId as string;
    const { targetId } = await p.send("Target.createTarget", { url: "about:blank", browserContextId: p.#context, ...size });
    p.#session = (await p.send("Target.attachToTarget", { targetId, flatten: true })).sessionId as string;
    await Promise.all([
      p.send("Runtime.enable"), p.send("Page.enable"),
      p.send("Emulation.setDeviceMetricsOverride", { ...size, deviceScaleFactor: 1, mobile: false }),
      p.send("Emulation.setFocusEmulationEnabled", { enabled: true }),
    ]);
    await p.send("Page.navigate", { url: `${inject("site")}?fast${query && `&${query}`}` });
    await p.#started();
    return p;
  }

  /** The app is there and has its first answers: whose library it is, the playlists, what is liked. */
  #started = () =>
    this.until(() => {
      const w = window as unknown as { __lsNav?: unknown; previewQuiet?(): number };
      return w.__lsNav !== undefined && !!document.querySelector(".app, .wrap") && w.previewQuiet!() > 50;
    }, "the preview to start");

  /** Starts the app again; the page's storage stays. */
  async reload(): Promise<void> {
    await this.eval(() => { Object.assign(window, { __lsNav: undefined }); setTimeout(() => location.reload(), 0); });
    await this.#started();
  }

  async close(): Promise<void> {
    await this.send("Target.disposeBrowserContext", { browserContextId: this.#context }, false).catch(() => {});
    this.ws.close();
  }

  send(method: string, params: Json = {}, session = true): Promise<Json> {
    const id = ++this.#id;
    return new Promise((ok, fail) => {
      this.#wait.set(id, { ok, fail });
      this.ws.send(JSON.stringify({ id, method, params, ...(session && this.#session ? { sessionId: this.#session } : {}) }));
    });
  }

  /** Runs a function in the page; its arguments and result travel as JSON. */
  async eval<R, A extends unknown[]>(fn: (...args: A) => R, ...args: A): Promise<Awaited<R>> {
    return this.#run<Awaited<R>>(`(${fn})(...${JSON.stringify(args)})`);
  }
  async #run<R>(expression: string): Promise<R> {
    const r = (await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true })) as {
      result: { value: R }; exceptionDetails?: { text: string; exception?: { description?: string } };
    };
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }

  /** Waits until the function returns something truthy, and returns that. */
  async until<R, A extends unknown[]>(fn: (...args: A) => R, what: string, ...args: A): Promise<NonNullable<Awaited<R>>> {
    for (const end = Date.now() + PATIENCE; Date.now() < end; await pause(25)) {
      const v = await this.eval(fn, ...args).catch(() => null);
      if (v) return v as NonNullable<Awaited<R>>;
      this.#broken(what);
    }
    throw new Error(`Waited too long for ${what}.`);
  }

  /** Nothing more will come of a page with an error in it. */
  #broken(what: string): void {
    if (this.errors.length) throw new Error(`The page has an error (while waiting for ${what}):\n${this.errors.join("\n")}`);
  }

  #all(t: Target): string {
    const [css, text] = typeof t === "string" ? [t, null] : t;
    return `(${FIND})(${JSON.stringify(css)}, ${JSON.stringify(text)})`;
  }
  count = (t: Target): Promise<number> => this.#run(`${this.#all(t)}.length`);
  /** The text of every match, with single spaces. */
  texts = (t: Target): Promise<string[]> => this.#run(`${this.#all(t)}.map((e) => e.textContent.replace(/\\s+/g, " ").trim())`);
  text = async (t: Target): Promise<string | undefined> => (await this.texts(t))[0];
  attr = (t: Target, name: string): Promise<string | null> => this.#run(`${this.#all(t)}[0]?.getAttribute(${JSON.stringify(name)}) ?? null`);

  async see(t: Target): Promise<void> {
    for (const end = Date.now() + PATIENCE; Date.now() < end; await pause(25)) {
      if (await this.count(t)) return;
      this.#broken(JSON.stringify(t));
    }
    throw new Error(`Waited too long to see ${JSON.stringify(t)}.`);
  }
  async gone(t: Target): Promise<void> {
    for (const end = Date.now() + PATIENCE; Date.now() < end; await pause(25)) if (!(await this.count(t))) return;
    throw new Error(`Waited too long for ${JSON.stringify(t)} to go.`);
  }

  async #point(t: Target): Promise<{ x: number; y: number }> {
    await this.see(t);
    return this.#run(`(() => { const e = ${this.#all(t)}[0]; e.scrollIntoView({ block: "nearest", inline: "nearest" });
      const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  }
  #mouse = (type: string, at: { x: number; y: number }, more: Json = {}) => this.send("Input.dispatchMouseEvent", { type, ...at, ...more });

  async hover(t: Target): Promise<void> {
    await this.#mouse("mouseMoved", await this.#point(t));
  }
  /**
   * Clicks where a user would: whatever is on top at the element's middle gets it. Waits for a disabled
   * button first (Play is one until the songs are there), because a click on it does nothing.
   */
  async click(t: Target, o: Mods & { right?: boolean; double?: boolean } = {}): Promise<void> {
    await this.see(t);
    for (const end = Date.now() + PATIENCE; await this.#run(`${this.#all(t)}[0]?.matches(":disabled") ?? false`); await pause(25)) {
      if (Date.now() > end) throw new Error(`Waited too long for ${JSON.stringify(t)} to be enabled.`);
    }
    const at = await this.#point(t);
    await this.#mouse("mouseMoved", at);
    const button = o.right ? "right" : "left";
    for (let clickCount = 1; clickCount <= (o.double ? 2 : 1); clickCount++) {
      await this.#mouse("mousePressed", at, { button, clickCount, modifiers: bits(o), buttons: o.right ? 2 : 1 });
      await this.#mouse("mouseReleased", at, { button, clickCount, modifiers: bits(o) });
    }
  }
  async drag(from: Target, dy: number): Promise<void> {
    const at = await this.#point(from);
    await this.#mouse("mouseMoved", at);
    await this.#mouse("mousePressed", at, { button: "left", clickCount: 1, buttons: 1 });
    for (let i = 1; i <= 8; i++) await this.#mouse("mouseMoved", { x: at.x, y: at.y + (dy * i) / 8 }, { button: "left", buttons: 1 });
    await this.#mouse("mouseReleased", { x: at.x, y: at.y + dy }, { button: "left", clickCount: 1 });
  }

  async press(key: string, m: Mods = {}): Promise<void> {
    const [code, vk, text] = KEYS[key] ?? [key, 0];
    const common = { key, code, windowsVirtualKeyCode: vk, modifiers: bits(m) };
    await this.send("Input.dispatchKeyEvent", { type: "keyDown", ...common, ...(text && !m.ctrl ? { text } : {}) });
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", ...common });
  }
  async type(text: string): Promise<void> {
    await this.send("Input.insertText", { text });
  }

  /** Goes to a page of the app, as a link would. */
  async go(route: { name: string; id?: string; q?: string }): Promise<void> {
    await this.eval((r) => (window as unknown as { __lsNav(r: unknown): void }).__lsNav(r), route);
  }
  /** What the interface asked the backend for so far, optionally only one command. */
  async calls(cmd?: string): Promise<{ cmd: string; args: Json }[]> {
    const all = await this.eval(() => (window as unknown as { previewCalls: { cmd: string; args: Json }[] }).previewCalls);
    return cmd ? all.filter((c) => c.cmd === cmd) : all;
  }
  async screenshot(): Promise<Buffer> {
    return Buffer.from((await this.send("Page.captureScreenshot", { format: "png" })).data as string, "base64");
  }
}

/** Songs in the list on the page. */
export const ROW = "main [role=row]:not(.head)";

/** Picks an order in the sort menu of the page. */
export async function sortBy(p: Page, label: string): Promise<void> {
  await p.click("main .sort");
  await p.click(["[role^=menuitem]", label]);
}
/** Which pages of Liked Songs were asked for. */
export const likedAsked = async (p: Page) => (await p.calls("saved_tracks")).filter((c) => c.args.limit === 50).map((c) => c.args.offset);
