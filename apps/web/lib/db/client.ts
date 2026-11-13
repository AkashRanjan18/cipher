import postgres from "postgres";

/**
 * The database connection.
 *
 * Supavisor in TRANSACTION MODE rather than a pool this process owns, because
 * every caller here is a serverless function: a pool that assumes a long-lived
 * process either leaks connections or spends the whole invocation opening one.
 * The pooler holds the connections and hands one out per transaction, which is
 * exactly the shape of the thing asking.
 *
 * WAS NEON'S HTTP DRIVER, and the reason it is not is worth writing down.
 * Neon bills compute by the hour and suspends an idle compute to make that
 * cheap. cipher's trigger worker queries every minute so that a stop fires
 * with the browser closed — so the compute never idles, never suspends, and
 * burned the whole 100 CU-hr monthly allowance in twelve days (23 Oct 2026).
 * Every route returned HTTP 402 for ten days. The product cannot stop polling
 * without breaking its own promise, so the database had to stop charging for
 * being awake.
 *
 * SERVER ONLY. DATABASE_URL has no NEXT_PUBLIC_ prefix, so importing this from
 * a client component gets undefined and a confusing runtime error rather than
 * a leaked credential — but it is still a bug, and the fix is to call an API
 * route instead.
 */

/**
 * Anything that runs a query as a tagged template and hands back rows.
 *
 * postgres.js already has this shape, and so did Neon's `sql` before it —
 * which is the only reason swapping one for the other was a single line.
 * Naming it is also what lets a test put a different Postgres behind the whole
 * data layer — see `useDriver`.
 */
export type Driver = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => Promise<Record<string, unknown>[]>;

let sql: Driver | null = null;

/**
 * Point every query in this folder at another Postgres. TESTS ONLY.
 *
 * NOT a convenience. Until this existed, `schema.sql` and the forty-odd
 * queries around it had never executed — the only way to run them was to own a
 * Neon account, so the most dangerous code in cipher was also the only code
 * with no tests. A driver seam costs four lines and lets the suite run the
 * real SQL against a real Postgres (PGlite, in-process) on every commit.
 *
 * Production never calls this: `db()` falls through to the pooler when unset.
 */
export function useDriver(driver: Driver | null): void {
  sql = driver;
}

export function db(): Driver {
  if (sql) return sql;
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. Rules cannot outlive the browser without it — see lib/db/schema.sql.",
    );
  }
  sql = postgres(url, {
    /*
     * NO PREPARED STATEMENTS. The transaction pooler gives a different backend
     * connection to each transaction, so a statement prepared on one is not
     * there on the next and the second call fails with "prepared statement
     * does not exist". This is the one setting that is not optional.
     */
    prepare: false,
    /*
     * One connection per invocation. A serverless function is its own process
     * and postgres.js defaults to ten — which, multiplied by every warm
     * instance, reaches Supavisor's client limit long before the traffic does.
     */
    max: 1,
    idle_timeout: 20,
    connect_timeout: 10,
  }) as unknown as Driver;
  return sql;
}

/** True when a database is configured at all. */
export function hasDb(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

/**
 * Postgres numerics arrive as strings.
 *
 * The driver does this deliberately — numeric holds values JavaScript's number
 * cannot — and it is exactly the sort of thing that silently concatenates
 * instead of adding. Everything read out of a numeric column goes through here.
 */
export function num(v: unknown): number {
  return typeof v === "number" ? v : Number(v);
}
