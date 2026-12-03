/**
 * The real-money positions panel: what the wallet holds, what it is worth,
 * and what it made, per coin. Pure assembly; the route does the reading.
 *
 * Quantity is the WALLET's (the chain is the truth); cost is cipher's
 * record (ledger.ts). A coin with no record shows its value and no P&L,
 * never a P&L computed against zero.
 */

import { reconcile, type LivePosition } from "./ledger.ts";

export interface PositionRow {
  mint: string;
  symbol: string;
  qty: number;
  valueUsd: number | null;
  /** Null when nothing in cipher's record says what these coins cost. */
  costUsd: number | null;
  pnlUsd: number | null;
  pnlPct: number | null;
  realisedUsd: number;
}

export function assemble(a: {
  held: Record<string, { amount: string; decimals: number }>;
  prices: Map<string, { usd: number }>;
  symbols: Map<string, string>;
  booked: Map<string, LivePosition>;
  /** Coins under this value are dust and are left off. */
  minUsd: number;
}): PositionRow[] {
  const rows: PositionRow[] = [];
  for (const [mint, h] of Object.entries(a.held)) {
    const wallet = BigInt(h.amount);
    const qty = Number(h.amount) / 10 ** h.decimals;
    const price = a.prices.get(mint)?.usd ?? null;
    const value = price != null ? qty * price : null;
    if (value != null && value < a.minUsd) continue;
    const book = a.booked.get(mint);
    let costUsd: number | null = null;
    let pnlUsd: number | null = null;
    if (book && book.qty > BigInt(0) && price != null) {
      const r = reconcile(book, wallet);
      if (r.basisQty > BigInt(0)) {
        costUsd = r.costUsd;
        pnlUsd = (Number(r.basisQty) / 10 ** h.decimals) * price - r.costUsd;
      }
    }
    rows.push({
      mint,
      symbol: a.symbols.get(mint) ?? `${mint.slice(0, 4)}…`,
      qty,
      valueUsd: value,
      costUsd,
      pnlUsd,
      pnlPct: costUsd && pnlUsd != null ? (pnlUsd / costUsd) * 100 : null,
      realisedUsd: book?.realisedUsd ?? 0,
    });
  }
  return rows.sort((x, y) => (y.valueUsd ?? 0) - (x.valueUsd ?? 0));
}
