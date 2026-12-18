import type { TokenInfo } from "../chain/tokens.ts";
import { MARKETS } from "../market/markets.ts";

/**
 * The two Discover lists that are rules rather than feeds.
 *
 * Both read the same pool: Jupiter's volume leaders and organic leaders over
 * 24 hours, up to 200 tokens, merged by mint. Major is the fixed list in
 * lib/market and needs no rule.
 *
 * Pure functions, so the rules are tested rather than eyeballed.
 */

/* The majors have their own tab. Leaving them in Trending would put SOL and
   the wrapped coins at the top of it every day, which says nothing. */
const MAJOR = new Set(MARKETS.map((m) => m.symbol));
const STABLE = new Set([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij", // cbBTC: wrapped, and Jupiter gives it no tag
]);

/*
 * NOT COINS ANYONE MEANS BY TRENDING. The first screenshot of Trending was
 * jlUSDC, JitoSOL, cbBTC, JupSOL, USDG, PYUSD: deep pools of things pegged to
 * a dollar or to SOL, which top any liquidity ranking and never move.
 * Jupiter tags them, so they are left out by tag rather than by a list.
 *   stable   dollar coins           lst   staked SOL
 *   yb       yield-bearing wrappers  major wrapped BTC/ETH
 *   stocks / rwa   tokenised shares and real-world assets
 */
const NOT_TRENDING = new Set(["stable", "lst", "yb", "jup-lend-earn", "major", "stocks", "rwa", "equities", "xstocks"]);

/* A dollar coin Jupiter forgot to tag (USDGO was the first): priced within
   2 cents of $1 and moved under half a percent in a day. */
function pegged(t: TokenInfo): boolean {
  return Math.abs(t.priceUsd - 1) <= 0.02 && Math.abs(t.change24h ?? 0) < 0.5;
}

/** Under these, a coin is not "trending" however fast it moved. */
export const TRENDING_MIN_LIQ = 25_000;
export const TRENDING_MIN_VOL = 50_000;

/** Every rule a coin must pass to wear the Cipher verified mark. */
export const VERIFIED = {
  minLiquidity: 100_000,
  minHolders: 1_000,
  minOrganic: 50,
  maxTop10Pct: 50,
} as const;

/** One list from several feeds: first sighting wins, nothing twice. */
export function merge(...lists: TokenInfo[][]): TokenInfo[] {
  const seen = new Map<string, TokenInfo>();
  for (const l of lists) for (const t of l) if (!seen.has(t.mint)) seen.set(t.mint, t);
  return [...seen.values()];
}

/**
 * TRENDING = MORE LIQUIDITY AND MORE VOLUME, together.
 *
 * Ranked by the geometric mean of the two, sqrt(liquidity × volume). A coin
 * with $10M of volume on $30K of liquidity (a thin pool being churned) and
 * one with $10M of liquidity and no trading both score low; a coin needs both
 * to rank. Summing them would let either one carry a coin alone.
 */
export function trending(tokens: TokenInfo[]): TokenInfo[] {
  return tokens
    .filter((t) => !MAJOR.has(t.mint) && !STABLE.has(t.mint))
    .filter((t) => !(t.tags ?? []).some((g) => NOT_TRENDING.has(g)) && !pegged(t))
    .filter((t) => t.liquidityUsd >= TRENDING_MIN_LIQ && (t.volume24hUsd ?? 0) >= TRENDING_MIN_VOL)
    .map((t) => ({ t, s: Math.sqrt(t.liquidityUsd * (t.volume24hUsd ?? 0)) }))
    .sort((a, b) => b.s - a.s)
    .map((x) => x.t);
}

/**
 * Why a coin fails Cipher verified, in words; empty when it passes.
 *
 * Kept as reasons rather than a boolean so the page can say what the mark
 * means, and so a test can say which rule a coin broke.
 */
export function unverifiedBecause(t: TokenInfo): string[] {
  const why: string[] = [];
  if (!t.verified) why.push("not verified by Jupiter");
  if (t.audit?.mintAuthorityDisabled !== true) why.push("more can still be minted");
  if (t.audit?.freezeAuthorityDisabled !== true) why.push("wallets can be frozen");
  if (t.liquidityUsd < VERIFIED.minLiquidity) why.push("liquidity under $100K");
  if (t.holderCount < VERIFIED.minHolders) why.push("under 1,000 holders");
  if (t.organicScore < VERIFIED.minOrganic) why.push("trading looks manufactured");
  const top = t.audit?.topHoldersPercentage;
  if (top != null && top > VERIFIED.maxTop10Pct) why.push("top 10 hold over half");
  return why;
}

/** Passing coins, most liquid first. */
export function cipherVerified(tokens: TokenInfo[]): TokenInfo[] {
  return tokens
    .filter((t) => !STABLE.has(t.mint) && !(t.tags ?? []).includes("stable") && unverifiedBecause(t).length === 0)
    .sort((a, b) => b.liquidityUsd - a.liquidityUsd);
}
