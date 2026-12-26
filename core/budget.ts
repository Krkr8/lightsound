export type BudgetEmit = (event: "rate-limited", payload: { until: number }) => void;

const HOUR = 3_600_000;
/** A limit further ahead than this is not believed: Spotify's longest so far was 9.5 hours. */
const LONGEST = 48 * HOUR;

/** Ends of the limits now in force (ms epoch), by address group. */
export type Limits = Record<string, number>;

/** Where limits are kept between two runs: a restart doesn't end them. */
export interface LimitStore {
  load(): Limits;
  save(limits: Limits): void;
}

/**
 * Counts Web API calls (automatic polling vs. user actions) and remembers long rate limits.
 * Spotify counts requests by address, so a limit covers one group of them (`limitGroup` in webapi.ts):
 * requests of that group are refused until it ends. Automatic calls rest while any limit is in force.
 */
export class Budget {
  private log: { at: number; automatic: boolean }[] = [];
  private readonly until = new Map<string, number>();

  constructor(
    private readonly emit: BudgetEmit = () => {},
    private readonly clock: () => number = Date.now,
    private readonly store?: LimitStore,
  ) {
    const now = clock();
    for (const [group, until] of Object.entries(store?.load() ?? {})) {
      if (until > now && until - now <= LONGEST) this.until.set(group, until);
    }
  }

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

  /** The limits still in force. */
  get limits(): Limits {
    const now = this.clock();
    for (const [group, until] of this.until) if (until <= now) this.until.delete(group);
    return Object.fromEntries(this.until);
  }

  /** Ms epoch until which automatic calls are refused; null when not limited. */
  get blockedUntil(): number | null {
    const ends = Object.values(this.limits);
    return ends.length ? Math.max(...ends) : null;
  }

  /** Ms epoch until which every call of the group is refused; null when it isn't limited. */
  blocked(group: string): number | null {
    return this.limits[group] ?? null;
  }

  /** Starts (or extends) a group's limit, and tells the user once for each. */
  block(until: number, group: string): void {
    const end = Math.min(until, this.clock() + LONGEST);
    const was = this.blocked(group);
    if (was !== null && end <= was) return;
    this.until.set(group, end);
    this.keep();
    if (was === null) this.announce(end);
  }

  /** Tells the user that Spotify asked for a pause. */
  announce(until: number): void {
    this.emit("rate-limited", { until });
  }

  /** Limits belong to a Client ID: with another one they are over. */
  clear(): void {
    if (!this.until.size) return;
    this.until.clear();
    this.keep();
  }

  private keep(): void {
    try {
      this.store?.save(this.limits);
    } catch (e) {
      console.warn("could not save the limit:", e);
    }
  }

  private prune(now: number): void {
    const cutoff = now - HOUR;
    if (this.log.length && this.log[0].at <= cutoff) this.log = this.log.filter((c) => c.at > cutoff);
  }
}
