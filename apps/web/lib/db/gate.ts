/**
 * A guard between every query and the connection.
 *
 * WHY THIS EXISTS (18 Dec 2026). Vercel's Fluid compute runs many requests
 * inside ONE warm instance, so the module-level driver in client.ts is shared
 * by all of them. Measured against the production pooler (Supavisor,
 * transaction mode, port 6543) with postgres.js 3.4.9: once more queries are in
 * flight than the driver has connections, the queued ones never come back —
 * and neither does anything sent on that connection afterwards. One page load
 * (`/api/rules` runs four queries at once) was enough to poison an instance,
 * and every later request on it hung until Vercel killed it. 94% of
 * /api/rules timed out, each holding 2 GB for minutes, and the free plan's
 * memory allowance was 84% gone.
 *
 * Two rules fix it:
 *
 *   NEVER MORE IN FLIGHT THAN CONNECTIONS. Extra queries wait here, in our own
 *   queue, rather than inside the driver where the hang happens.
 *
 *   A DEADLINE ON EVERY QUERY. A query that outlives it is reported as an
 *   error, and the driver is thrown away so the next query gets a fresh
 *   connection. A stuck connection costs one request eight seconds, not every
 *   request on the instance its full timeout.
 *
 * Pure and tested (lib/db/__tests__/gate.test.ts): it knows nothing about
 * postgres, only about a function that returns a promise.
 */

export type Query<T> = () => Promise<T>;

export class DbTimeout extends Error {
  constructor(ms: number) {
    super(`database did not answer within ${ms}ms`);
    this.name = "DbTimeout";
  }
}

export interface Gate {
  run<T>(q: Query<T>): Promise<T>;
  /** For tests and logs: queries running, and queries waiting. */
  load(): { running: number; waiting: number };
}

/**
 * @param limit    queries allowed in flight at once — the driver's `max`
 * @param ms       how long one query may take before it is abandoned
 * @param onStuck  called once per abandoned query; client.ts drops the driver
 */
export function gate(limit: number, ms: number, onStuck: () => void): Gate {
  let running = 0;
  const waiting: (() => void)[] = [];

  const release = () => {
    running--;
    const next = waiting.shift();
    if (next) next();
  };

  const acquire = () =>
    new Promise<void>((resolve) => {
      if (running < limit) {
        running++;
        resolve();
      } else {
        waiting.push(() => {
          running++;
          resolve();
        });
      }
    });

  return {
    async run<T>(q: Query<T>): Promise<T> {
      await acquire();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          q(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              onStuck();
              reject(new DbTimeout(ms));
            }, ms);
          }),
        ]);
      } finally {
        clearTimeout(timer);
        /*
         * Released even when the query is abandoned: the slot belongs to the
         * request, and the stuck connection it was waiting on is being thrown
         * away by onStuck, so nothing else will ever be queued behind it.
         */
        release();
      }
    },
    load: () => ({ running, waiting: waiting.length }),
  };
}
