import { describe, expect, it, vi } from "vitest";
import { latestOnly } from "./async";

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("latestOnly", () => {
  it("applies only the newest call when responses arrive out of order", async () => {
    const calls: Record<string, ReturnType<typeof deferred<string>>> = {};
    const onResult = vi.fn();
    const run = latestOnly((q: string) => (calls[q] = deferred<string>()).promise, onResult);
    run("a");
    run("ab");
    calls["ab"].resolve("result ab");
    await flush();
    calls["a"].resolve("result a");
    await flush();
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith("result ab", "ab");
  });

  it("passes the call's arguments to the result handler", async () => {
    const onResult = vi.fn();
    const run = latestOnly(async (q: string, offset: number) => `${q}@${offset}`, onResult);
    run("x", 10);
    await flush();
    expect(onResult).toHaveBeenCalledWith("x@10", "x", 10);
  });

  it("ignores errors from stale calls but reports the newest one", async () => {
    const calls: ReturnType<typeof deferred<string>>[] = [];
    const onResult = vi.fn();
    const onError = vi.fn();
    const run = latestOnly(() => (calls[calls.length] = deferred<string>()).promise, onResult, onError);
    run();
    run();
    calls[0].reject(new Error("old"));
    await flush();
    expect(onError).not.toHaveBeenCalled();
    calls[1].reject(new Error("new"));
    await flush();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(String(onError.mock.calls[0][0])).toContain("new");
  });

  it("cancel drops a pending result", async () => {
    const d = deferred<string>();
    const onResult = vi.fn();
    const run = latestOnly(() => d.promise, onResult);
    run();
    run.cancel();
    d.resolve("late");
    await flush();
    expect(onResult).not.toHaveBeenCalled();
  });

  it("reports whether a call is still pending", async () => {
    const d = deferred<string>();
    const run = latestOnly(() => d.promise, () => {});
    expect(run.pending).toBe(false);
    run();
    expect(run.pending).toBe(true);
    d.resolve("done");
    await flush();
    expect(run.pending).toBe(false);
  });
});
