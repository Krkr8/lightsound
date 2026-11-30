export type BudgetEmit = (event: "rate-limited", payload: { until: number }) => void;

const HOUR = 3_600_000;

/**
 * Counts Web API calls (automatic polling vs. user actions) and remembers a long rate limit.
 * While `blockedUntil` is in the future, automatic calls are refused; user actions still go out.
 */
export class Budget {
  private log: { at: number; automatic: boolean }[] = [];
  private until: number | null = null;

  constructor(
    private readonly emit: BudgetEmit = () => {},
    private readonly clock: () => number = Date.now,
  ) {}

  record(automatic: boolean, at: number = this.clock()): void {
    this.log.push({ at, automatic });
    this.prune(at);
  }

  /** Calls in the last hour. */
  perHour(now: number = this.clock()): { automatic: number; user: number } {
    this.prune(now);
    let automatic = 0;
    let user = 0;
    for (const c of this.log) {
      if (c.at > now - HOUR && c.at <= now) c.automatic ? automatic++ : user++;
    }
    return { automatic, user };
  }

  /** Ms epoch until which automatic calls are refused; null when not limited. */
  get blockedUntil(): number | null {
    if (this.until !== null && this.until <= this.clock()) this.until = null;
    return this.until;
  }

  /** Starts (or extends) a block and tells the UI once per block. */
  block(until: number): void {
    const was = this.blockedUntil;
    if (was !== null && until <= was) return;
    this.until = until;
    if (was === null) this.emit("rate-limited", { until });
  }

  private prune(now: number): void {
    const cutoff = now - HOUR;
    if (this.log.length && this.log[0].at <= cutoff) this.log = this.log.filter((c) => c.at > cutoff);
  }
}
