/**
 * IS THE RELAY TELLING THE TRUTH RIGHT NOW? One answer, from the three feeds
 * every number it serves depends on. Pure, so the rules are tested rather
 * than trusted.
 *
 * Read by three things:
 *   /health          200 when all is well, 503 when not — what an outside
 *                    monitor watches, and what a person can open in a browser
 *   every screen     a `health` event every 2s, so a browser stops trusting
 *                    the relay's numbers the moment the relay stops trusting them
 *   the self-heal    a feed down for SELF_HEAL_MS despite its redials, and the
 *                    process exits for systemd to start it fresh — the last
 *                    resort for a failure nobody predicted
 */

export interface Signals {
  now: number;
  startedAt: number;
  launches: { healthy: boolean; lastHeard: number; lastLaunch: number; redials: number };
  helius: { healthy: boolean; lastHeard: number; redials: number };
  solUsd: { usd: number | null; updatedAt: number; streamHealthy: boolean };
}

export interface Health {
  ok: boolean;
  /** New tokens are arriving. */
  launches: boolean;
  /** Chain prices are arriving. */
  prices: boolean;
  /** Dollar prices can be computed from a SOL rate under 30s old. */
  solUsd: boolean;
  /** Plain sentences, one per thing wrong. */
  problems: string[];
  ages: { launchesS: number | null; heliusS: number | null; solUsdS: number | null; lastLaunchS: number | null };
}

/** A fresh process gets this long to connect before it is called unhealthy. */
export const GRACE_MS = 45_000;
export const SOL_FRESH_MS = 30_000;

const age = (now: number, t: number) => (t ? Math.round((now - t) / 1000) : null);

export function health(s: Signals): Health {
  const starting = s.now - s.startedAt < GRACE_MS;
  const launches = starting || s.launches.healthy;
  const prices = starting || s.helius.healthy;
  const solUsd = starting || (s.solUsd.usd !== null && s.now - s.solUsd.updatedAt <= SOL_FRESH_MS);
  const problems: string[] = [];
  if (!launches) problems.push(`launch feed down (last heard ${age(s.now, s.launches.lastHeard) ?? "never"}s ago, ${s.launches.redials} redials)`);
  if (!prices) problems.push(`chain feed down (last heard ${age(s.now, s.helius.lastHeard) ?? "never"}s ago, ${s.helius.redials} redials)`);
  if (!solUsd) problems.push(`SOL/USD stale (${age(s.now, s.solUsd.updatedAt) ?? "never"}s old)`);
  return {
    ok: problems.length === 0,
    launches,
    prices,
    solUsd,
    problems,
    ages: {
      launchesS: age(s.now, s.launches.lastHeard),
      heliusS: age(s.now, s.helius.lastHeard),
      solUsdS: age(s.now, s.solUsd.updatedAt),
      lastLaunchS: age(s.now, s.launches.lastLaunch),
    },
  };
}

/**
 * How long each problem has lasted, and whether it is time for the last
 * resort. `since` is mutated: the first moment each feed was seen down.
 */
export const SELF_HEAL_MS = 10 * 60_000;

export function shouldRestart(h: Health, now: number, since: Map<string, number>): string | null {
  for (const [name, up] of [["launches", h.launches], ["prices", h.prices], ["solUsd", h.solUsd]] as const) {
    if (up) {
      since.delete(name);
      continue;
    }
    const first = since.get(name) ?? now;
    since.set(name, first);
    if (now - first >= SELF_HEAL_MS) return `${name} down for ${Math.round((now - first) / 60_000)} minutes`;
  }
  return null;
}
