/**
 * How far a Pump.fun token is through its bonding curve, from its price alone.
 *
 * Beads' Final Stretch column is "close to graduating", and graduating on
 * Pump.fun means the curve has sold its last token. Neither Jupiter nor the
 * relay's board reports that directly, but the curve is a fixed
 * constant-product formula, so the price says exactly where on it a token is:
 *
 *   virtual SOL x virtual tokens = k, starting at 30 SOL x 1,073,000,191
 *   price (SOL per token)        = vSol / vTok = vSol^2 / k
 *   tokens sold                  = 1,073,000,191 - k / vSol
 *   graduation                   = 793,100,000 sold (vTok = 279,900,191)
 *
 * So progress runs 0 at launch (cap ~28 SOL) to 1 at graduation (~411 SOL).
 * Checked in the tests against both ends.
 *
 * PUMP.FUN ONLY. Other launchpads use other curves; for them this returns
 * null and Beads shows no bar rather than a made-up one.
 *
 * cipher: derived, not read. If Pump.fun changes its curve constants this
 * drifts until updated; the exact figure is the curve account's
 * realTokenReserves, which the relay already decodes (apps/indexer/src/curve.ts)
 * and can send once it puts progress on its board.
 */

const V_SOL0 = 30;
const V_TOK0 = 1_073_000_191;
const K = V_SOL0 * V_TOK0;
const SELLABLE = 793_100_000;
const SUPPLY = 1_000_000_000;

/** Progress 0..1 from the market cap in SOL (price x 1B supply). */
export function progressFromCapSol(capSol: number): number | null {
  if (!Number.isFinite(capSol) || capSol <= 0) return null;
  const priceSol = capSol / SUPPLY;
  const vSol = Math.sqrt(priceSol * K);
  const sold = V_TOK0 - K / vSol;
  return Math.min(1, Math.max(0, sold / SELLABLE));
}

/**
 * Same, from the USD PRICE and the SOL price. Null for anything not on Pump.fun.
 *
 * FROM THE PRICE, NEVER THE CAP. Some Pump.fun coins are minted with two
 * billion tokens, not one, so Jupiter's cap for them is double what the curve
 * formula assumes — measured 18 Dec 2026: a coin at 93% showed a cap past
 * graduation and read 100%. The curve sets the price per token directly, so
 * the price is the one number that means the same thing on every coin.
 */
export function bondingProgress(priceUsd: number | null, solUsd: number | null, launchpad: string | null): number | null {
  if (launchpad !== "pump.fun" || !priceUsd || !solUsd || solUsd <= 0) return null;
  return progressFromCapSol((priceUsd / solUsd) * SUPPLY);
}

/** The cap, in SOL, at which a Pump.fun token graduates. For tests and labels. */
export const GRADUATION_CAP_SOL = ((K / (V_TOK0 - SELLABLE)) / (V_TOK0 - SELLABLE)) * SUPPLY;
