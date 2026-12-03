/**
 * Real-money positions: what is held, what it cost, what was booked.
 *
 * The WALLET is the truth for how much is held; this is the truth for what
 * it cost. They disagree whenever coins move without a cipher swap: a stop
 * Jupiter fired, a transfer out, an airdrop in. CLAUDE.md's rules for that,
 * learnt on the paper engine:
 *   - tokens received by transfer have NO cost basis; they are excluded
 *     from P&L, never treated as free (that makes every sale pure profit)
 *   - a sell bigger than the known balance clamps at zero; it never goes
 *     negative and poisons everything downstream
 *
 * Pure, and base units are bigint (a uint64 does not fit a double).
 */

export interface LivePosition {
  /** Base units with a known cost. */
  qty: bigint;
  /** Dollars paid for `qty`, average cost. */
  costUsd: number;
  realisedUsd: number;
}

export const EMPTY: LivePosition = { qty: BigInt(0), costUsd: 0, realisedUsd: 0 };

export function applyFill(p: LivePosition, f: { side: "buy" | "sell"; qty: bigint; usd: number }): LivePosition {
  if (f.qty <= BigInt(0)) return p;
  if (f.side === "buy") return { qty: p.qty + f.qty, costUsd: p.costUsd + f.usd, realisedUsd: p.realisedUsd };
  if (p.qty <= BigInt(0)) return p; // all of it came by transfer: nothing known to book
  /* Only the part with a known cost is booked, at its share of the proceeds. */
  const known = f.qty > p.qty ? p.qty : f.qty;
  const share = Number(known) / Number(f.qty);
  const costOut = p.costUsd * (Number(known) / Number(p.qty));
  return {
    qty: p.qty - known,
    costUsd: known === p.qty ? 0 : p.costUsd - costOut,
    realisedUsd: p.realisedUsd + f.usd * share - costOut,
  };
}

/**
 * The position as it stands against the wallet. Fewer coins in the wallet
 * than recorded (a stop fired, a transfer out): the cost shrinks in
 * proportion. More (a transfer in): the extra carries no cost, so P&L is
 * measured on `basisQty` only.
 */
export function reconcile(p: LivePosition, walletQty: bigint): { qty: bigint; basisQty: bigint; costUsd: number } {
  if (walletQty >= p.qty) return { qty: walletQty, basisQty: p.qty, costUsd: p.costUsd };
  if (p.qty <= BigInt(0)) return { qty: walletQty, basisQty: BigInt(0), costUsd: 0 };
  return { qty: walletQty, basisQty: walletQty, costUsd: p.costUsd * (Number(walletQty) / Number(p.qty)) };
}

/** Basis points the fill came out worse than the quote (negative = better). */
export function slippageBps(quotedOut: number, actualOut: number): number | null {
  if (!(quotedOut > 0) || !(actualOut >= 0)) return null;
  return ((quotedOut - actualOut) / quotedOut) * 10_000;
}
