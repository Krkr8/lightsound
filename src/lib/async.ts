export interface Latest<A extends unknown[]> {
  (...args: A): void;
  /** Drops whatever call is in flight. */
  cancel(): void;
  /** True while the newest call has not settled. */
  readonly pending: boolean;
}

/**
 * Wraps an async function so only the newest call's outcome is applied.
 * Results (or errors) of calls that were overtaken by a later call, or cancelled, are dropped.
 */
export function latestOnly<A extends unknown[], R>(
  fn: (...args: A) => Promise<R>,
  onResult: (result: R, ...args: A) => void,
  onError?: (error: unknown, ...args: A) => void,
): Latest<A> {
  let seq = 0;
  let pending = false;
  const run = ((...args: A) => {
    const mine = ++seq;
    pending = true;
    let promise: Promise<R>;
    try {
      promise = fn(...args);
    } catch (e) {
      promise = Promise.reject(e);
    }
    promise.then(
      (result) => {
        if (mine !== seq) return;
        pending = false;
        onResult(result, ...args);
      },
      (error) => {
        if (mine !== seq) return;
        pending = false;
        onError?.(error, ...args);
      },
    );
  }) as Latest<A>;
  run.cancel = () => {
    seq++;
    pending = false;
  };
  Object.defineProperty(run, "pending", { get: () => pending });
  return run;
}
