import type { TokenInfo, WindowKey } from "../chain/tokens.ts";
import { displayCap } from "../chain/tokens.ts";
import { MARKETS } from "../market/markets.ts";

/**
 * TRENDING, GAINERS and MAJOR, as the trenches screens build them
 * (31 Dec 2026, the user, after a read of Axiom Discover, Ave Market and
 * GMGN Trending). Every one of their tabs is the same three parts:
 *
 *     who gets in        a floor, so nothing untradeable or faked lists
 *     how it is ordered  one sort
 *     a window           5m / 1h / 4h / 24h, which changes the sort
 *
 * Pure functions over the Discover pool, so the rules are tested.
 */

const MAJOR = new Set(MARKETS.map((m) => m.symbol));
const STABLE_TAGS = new Set(["stable", "lst", "yb", "jup-lend-earn", "major", "stocks", "rwa", "equities", "xstocks"]);

/* Dollar coins, staked SOL, wrapped majors and tokenised shares: deep, never
   moving, and never what anyone means by a list of coins. */
function plain(t: TokenInfo): boolean {
  if (MAJOR.has(t.mint)) return false;
  if ((t.tags ?? []).some((g) => STABLE_TAGS.has(g))) return false;
  if (Math.abs(t.priceUsd - 1) <= 0.02 && Math.abs(t.change24h ?? 0) < 0.5) return false;
  return true;
}

/** Real trading in a window: organic dollars, all trades, and the move. */
export function activity(t: TokenInfo, frame: WindowKey) {
  const w = t.windows?.[frame] ?? null;
  if (!w) return null;
  const trades = (w.buys ?? 0) + (w.sells ?? 0);
  return {
    organicUsd: w.buyOrganicUsd + w.sellOrganicUsd,
    volumeUsd: w.buyVolumeUsd + w.sellVolumeUsd,
    trades,
    change: w.priceChangePct,
  };
}

/** Below this, a coin is too thin to list at all: a $500 buy moves it 5%. */
export const MIN_LIQUIDITY = 10_000;

/* Trades a window needs before its figures mean anything. Fewer than this and
   one wallet can paint the whole picture. */
export const MIN_TRADES: Record<WindowKey, number> = { "5m": 20, "1h": 50, "6h": 120, "24h": 200 };

/* Organic dollars a window needs for Trending: honest buying and selling,
   with wash loops taken out by Jupiter's own scoring. */
export const MIN_ORGANIC: Record<WindowKey, number> = { "5m": 2_000, "1h": 10_000, "6h": 30_000, "24h": 50_000 };

/**
 * TRENDING = HOW BUSY A COIN IS FOR ITS SIZE, in the window, counting only
 * real trading.
 *
 * Score = organic volume ÷ market cap (the share of the coin that honestly
 * changed hands), with the cap floored at $100K so a $5K coin with three
 * trades cannot divide its way to the top. A $90K coin turning over its whole
 * value in an hour outranks a $50M coin that is always busy, which is what
 * GMGN's Trending does; and a coin pumped by one wallet trading with itself
 * has no organic volume, so it cannot trend at all, which is GMGN's
 * "exclude wash trading" switch, built in.
 */
export function trendingNow(tokens: TokenInfo[], frame: WindowKey): TokenInfo[] {
  return tokens
    .filter(plain)
    .filter((t) => t.liquidityUsd >= MIN_LIQUIDITY)
    .map((t) => ({ t, a: activity(t, frame), cap: displayCap(t) ?? 0 }))
    .filter((x) => x.a && x.a.trades >= MIN_TRADES[frame] && x.a.organicUsd >= MIN_ORGANIC[frame])
    .map((x) => ({ t: x.t, s: x.a!.organicUsd / Math.max(x.cap, 100_000) }))
    .sort((a, b) => b.s - a.s)
    .map((x) => x.t);
}

/**
 * GAINERS = BIGGEST PRICE MOVE UP IN THE WINDOW, among coins with enough
 * liquidity and enough trades that the move is real. Ave's Gainers carries a
 * liquidity floor for the same reason: without one, the top is always a coin
 * that went up 4,000% on two trades.
 */
export function gainers(tokens: TokenInfo[], frame: WindowKey): TokenInfo[] {
  return tokens
    .filter(plain)
    .filter((t) => t.liquidityUsd >= MIN_LIQUIDITY)
    .map((t) => ({ t, a: activity(t, frame) }))
    .filter((x) => x.a && x.a.change !== null && x.a.change > 0 && x.a.trades >= MIN_TRADES[frame])
    .sort((a, b) => (b.a!.change ?? 0) - (a.a!.change ?? 0))
    .map((x) => x.t);
}

/** The bar a memecoin clears to sit beside SOL, BTC and ETH in Major. */
export const BLUE_CHIP = {
  minAgeDays: 30,
  minCap: 10_000_000,
  minHolders: 10_000,
  minLiquidity: 250_000,
  minOrganic: 50,
} as const;

const DAY = 86_400_000;

/** Old, large, widely held, verified and honestly traded: GMGN's Blue Chip. */
export function blueChip(t: TokenInfo, now = Date.now()): boolean {
  const born = t.createdAt ? Date.parse(t.createdAt) : NaN;
  return (
    plain(t) &&
    t.verified &&
    Number.isFinite(born) &&
    now - born >= BLUE_CHIP.minAgeDays * DAY &&
    (displayCap(t) ?? 0) >= BLUE_CHIP.minCap &&
    t.holderCount >= BLUE_CHIP.minHolders &&
    t.liquidityUsd >= BLUE_CHIP.minLiquidity &&
    t.organicScore >= BLUE_CHIP.minOrganic
  );
}

/**
 * MAJOR = the fixed majors (SOL, BTC, ETH and the rest in lib/discover/majors)
 * plus every memecoin in the pool that clears the blue-chip bar, largest
 * first. The majors stay whatever the pool says, so SOL is never missing.
 */
export function majorList(majors: TokenInfo[], pool: TokenInfo[], now = Date.now()): TokenInfo[] {
  const seen = new Set(majors.map((t) => t.mint));
  const chips = pool.filter((t) => !seen.has(t.mint) && blueChip(t, now));
  return [...majors, ...chips].sort((a, b) => (displayCap(b) ?? 0) - (displayCap(a) ?? 0));
}
