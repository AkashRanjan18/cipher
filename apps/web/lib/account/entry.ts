import type { Fill } from "./paper.ts";

/*
 * IN lib/, AND SHARED, because two cards on one screen each worked this out
 * their own way and disagreed. The Positions card used the function below;
 * the Holders table used the ledger's cost basis, which has the fee blended
 * in. Same position, same moment: "Avg. entry $80.73 · Invested $661.10" in
 * one and "$80.85 · $662.10" in the other (13 Nov 2026). One definition now,
 * and a test beside it.
 */

/**
 * THE PRICE THE MARKET FILLED AT, averaged over the buys of one position —
 * what fomo shows as "average entry". The user's call, 19 Sep 2026: the
 * entry is the execution price, with cipher's fee NOT blended in (it made a
 * 118M-cap buy read as a 122M entry). P&L and Invested still include the fee,
 * because that money really was paid.
 *
 * `from`/`to` (Unix seconds) bound one round trip; without them, the position
 * currently open — the buys since the holding was last empty.
 */
export function executionEntry(fills: Fill[], mint: string, from?: number, to?: number): number | null {
  let qty = 0;
  let boughtQty = 0;
  let boughtUsd = 0;
  for (const f of fills) {
    if (f.mint !== mint) continue;
    if (from !== undefined && (f.ts < from || f.ts > (to ?? Infinity))) continue;
    if (f.side === "buy") {
      if (from === undefined && qty <= 1e-9) {
        boughtQty = 0;
        boughtUsd = 0;
      }
      qty += f.qty;
      boughtQty += f.qty;
      boughtUsd += f.qty * f.price;
    } else {
      qty -= f.qty;
    }
  }
  return boughtQty > 0 ? boughtUsd / boughtQty : null;
}
