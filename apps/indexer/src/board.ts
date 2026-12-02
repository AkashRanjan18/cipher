import type { FeedEvent, Launch } from "./launches.ts";

/**
 * The New and Graduated columns, held in memory.
 *
 * In memory, not a database, because the question these columns answer is
 * "what launched in the last few minutes": a restart losing the list costs a
 * few minutes of history that refills by itself. Bounded, so a busy day
 * cannot grow it without limit.
 *
 * cipher: one process holds the board. Two relay instances would each hold
 * their own; the upgrade is a shared store (Redis or a Postgres table) once
 * there is more than one.
 */
export interface Row extends Launch {
  /** When cipher heard about it, ms. The chain's own time arrives in Part 2. */
  seenAt: number;
  graduatedAt: number | null;
}

export class Board {
  private rows = new Map<string, Row>();
  /* Graduations of tokens launched before cipher was listening. Kept so the
     Graduated column is not empty for the first hour after every restart. */
  private orphans = new Map<string, number>();

  /* A plain field, not `private readonly cap` in the constructor: Node runs
     these files by stripping types, and it cannot strip that shorthand. */
  private readonly cap: number;
  constructor(cap = 500) {
    this.cap = cap;
  }

  apply(e: FeedEvent, now: number): void {
    if (e.kind === "launch") {
      /* The feed can repeat itself across a reconnect. First sighting wins. */
      if (this.rows.has(e.mint)) return;
      this.rows.set(e.mint, { ...e, seenAt: now, graduatedAt: null });
      this.trim(this.rows);
      return;
    }
    const row = this.rows.get(e.mint);
    if (row) row.graduatedAt ??= now;
    else {
      this.orphans.set(e.mint, now);
      this.trim(this.orphans);
    }
  }

  /** Newest first: what the New column shows. */
  fresh(limit = 50): Row[] {
    return [...this.rows.values()].filter((r) => r.graduatedAt === null).reverse().slice(0, limit);
  }

  /** Most recently graduated first. Mints only for tokens seen launching. */
  graduated(limit = 50): { mint: string; graduatedAt: number; row: Row | null }[] {
    const known = [...this.rows.values()]
      .filter((r) => r.graduatedAt !== null)
      .map((r) => ({ mint: r.mint, graduatedAt: r.graduatedAt!, row: r }));
    const other = [...this.orphans].map(([mint, graduatedAt]) => ({ mint, graduatedAt, row: null }));
    return [...known, ...other].sort((a, b) => b.graduatedAt - a.graduatedAt).slice(0, limit);
  }

  get size(): number {
    return this.rows.size;
  }

  /* Maps keep insertion order, so the first key is the oldest. */
  private trim(m: Map<string, unknown>): void {
    while (m.size > this.cap) m.delete(m.keys().next().value!);
  }
}
