import type { Command, Ctx } from "./commands";

/** Run a registry command. Unknown names are rejected; failures reject with a plain string. */
export async function dispatch(
  registry: Record<string, Command>,
  ctx: Ctx,
  name: unknown,
  args: unknown,
): Promise<unknown> {
  if (typeof name !== "string" || !Object.hasOwn(registry, name)) {
    throw `Unknown command: ${String(name)}`;
  }
  const a = args && typeof args === "object" && !Array.isArray(args) ? (args as Record<string, unknown>) : {};
  try {
    return await registry[name](a, ctx);
  } catch (e) {
    ctx.log?.add(name, e);
    throw e instanceof Error ? e.message : String(e);
  }
}

export type Envelope = { ok: true; value: unknown } | { ok: false; error: string };

/** Wrap a dispatch result so Electron's own "Error invoking remote method" text never reaches the page. */
export async function toEnvelope(p: Promise<unknown>): Promise<Envelope> {
  try {
    return { ok: true, value: await p };
  } catch (e) {
    return { ok: false, error: typeof e === "string" ? e : e instanceof Error ? e.message : String(e) };
  }
}

/** Preload side: return the value or throw exactly the command's error string. */
export function fromEnvelope(env: Envelope): unknown {
  if (env && env.ok === true) return env.value;
  throw env && env.ok === false ? String(env.error) : "Invalid response";
}
