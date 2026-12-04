import type { TokenInfo } from "./tokens.ts";

/**
 * cipher's own launch feed, merged into the New column.
 *
 * Jupiter's /recent list reaches the screen 10-25 seconds after a launch: the
 * route caches it for ten seconds and the panel polls every fifteen. The relay
 * on the Oracle box hears every Pump.fun launch from PumpPortal the moment it
 * is created and holds them in memory (apps/indexer/src/board.ts), so the
 * panel reads that list directly and puts what Jupiter has not caught up with
 * at the top.
 *
 * Jupiter stays the backup and the better record: once it knows a token its
 * row is used (icon, liquidity, holders, audit, the safety warnings), and the
 * relay row only ever stands in for the seconds before that.
 */

/** One row of the relay's GET /board "new" list. */
export interface RelayLaunch {
  mint: string;
  symbol: string | null;
  name: string | null;
  seenAt: number;
  price: { usd: number; marketCapUsd: number } | null;
}

/** The warning on every row Jupiter has not seen yet. Never a blank. */
export const UNCHECKED = "Just launched — no safety checks yet.";

const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** A relay row as a token the list can draw. Nothing is invented: unknowns are null or zero. */
export function fromRelay(r: RelayLaunch): TokenInfo & { warnings: string[] } {
  return {
    mint: r.mint,
    symbol: (r.symbol ?? "").slice(0, 16),
    name: (r.name ?? "").slice(0, 40),
    /* Every Pump.fun token is minted with 6. */
    decimals: 6,
    verified: false,
    organicScore: 0,
    holderCount: 0,
    liquidityUsd: 0,
    priceUsd: r.price?.usd ?? 0,
    mcap: r.price?.marketCapUsd ?? null,
    fdv: r.price?.marketCapUsd ?? null,
    audit: null,
    lifecycle: "bonding",
    launchpad: "pump.fun",
    graduatedAt: null,
    dev: null,
    createdAt: new Date(r.seenAt).toISOString(),
    volume24hUsd: null,
    traders24h: null,
    change24h: null,
    icon: null,
    windows: { "5m": null, "1h": null, "4h": null, "24h": null },
    warnings: [UNCHECKED],
  } as TokenInfo & { warnings: string[] };
}

/** Untrusted JSON from the relay → rows, or nothing. */
export function readBoard(body: unknown): RelayLaunch[] {
  const list = (body as { new?: unknown })?.new;
  if (!Array.isArray(list)) return [];
  return list.filter((r): r is RelayLaunch =>
    !!r && typeof r === "object" && typeof r.mint === "string" && MINT.test(r.mint) && typeof r.seenAt === "number");
}

/**
 * Newest first. Jupiter's row wins for any mint both know; relay-only rows
 * are placed by when they launched, so a coin seen a second ago sits above
 * one Jupiter listed a minute ago.
 */
export function mergeLaunches<T extends TokenInfo>(jupiter: T[], relay: RelayLaunch[], limit = 60): (T | ReturnType<typeof fromRelay>)[] {
  const known = new Set(jupiter.map((t) => t.mint));
  const born = (t: TokenInfo) => (t.createdAt ? Date.parse(t.createdAt) || 0 : 0);
  const extra = relay.filter((r) => !known.has(r.mint)).map(fromRelay);
  return [...extra, ...jupiter].sort((a, b) => born(b) - born(a)).slice(0, limit);
}
