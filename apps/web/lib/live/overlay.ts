import type { TokenInfo, WindowKey } from "../chain/tokens.ts";

/**
 * A coin's record from Jupiter, moved to the price the relay saw on chain.
 *
 * Jupiter's record arrives every 20 seconds; the relay's price arrives the
 * moment a trade lands (one Solana slot, ~0.4s). Everything on the record
 * that is a price times something moves with the price by the same ratio:
 * market cap and fully diluted value are price x supply, and a window's
 * change is measured from a fixed opening price, so
 *
 *     new change = (1 + old change) x (live / jupiter) - 1
 *
 * Volume, trades, holders and liquidity are NOT a function of the price and
 * are left alone here: a number that only looks live is worse than one that
 * is honestly 20 seconds old.
 *
 * Pure, so it is tested (lib/live/__tests__/overlay.test.ts).
 */

/**
 * A live price this far from Jupiter's is a misread, not a move. A coin can
 * 5x in 20 seconds; it does not 20x while Jupiter's own feed still shows the
 * old figure. Past these bounds the record is shown unchanged.
 */
export const MAX_RATIO = 20;
export const MIN_RATIO = 1 / MAX_RATIO;

/** Percent in, percent out. Null stays null: "no history" is not "no move". */
export function movedChange(pct: number | null, ratio: number): number | null {
  if (pct === null || !Number.isFinite(pct)) return pct;
  return ((1 + pct / 100) * ratio - 1) * 100;
}

export function liveRatio(jupiterUsd: number, liveUsd: number | undefined): number | null {
  if (liveUsd === undefined || !Number.isFinite(liveUsd) || liveUsd <= 0) return null;
  if (!Number.isFinite(jupiterUsd) || jupiterUsd <= 0) return null;
  const r = liveUsd / jupiterUsd;
  if (r > MAX_RATIO || r < MIN_RATIO) return null;
  return r;
}

const scale = (v: number | null, r: number) => (v === null ? null : v * r);

export function liveToken(t: TokenInfo, liveUsd: number | undefined): TokenInfo {
  const r = liveRatio(t.priceUsd, liveUsd);
  if (r === null || r === 1) return t;
  const windows = {} as TokenInfo["windows"];
  for (const k of Object.keys(t.windows ?? {}) as WindowKey[]) {
    const w = t.windows[k];
    windows[k] = w ? { ...w, priceChangePct: movedChange(w.priceChangePct, r) } : w;
  }
  return {
    ...t,
    priceUsd: liveUsd as number,
    mcap: scale(t.mcap, r),
    fdv: scale(t.fdv, r),
    change24h: movedChange(t.change24h, r),
    windows,
  };
}

/** The whole list, untouched where the relay has nothing. Same array back when nothing moved. */
export function liveTokens(tokens: TokenInfo[], live: Record<string, number>): TokenInfo[] {
  let moved = false;
  const out = tokens.map((t) => {
    const n = liveToken(t, live[t.mint]);
    if (n !== t) moved = true;
    return n;
  });
  return moved ? out : tokens;
}
