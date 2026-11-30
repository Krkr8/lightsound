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
    throw e instanceof Error ? e.message : String(e);
  }
}
