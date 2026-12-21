import type { PublicTrade } from "./profiles.ts";

/**
 * One row per trader in one coin, for the terminal's Thesis tab (21 Dec 2026,
 * the user's design): what they hold, what it cost, what they have made, and
 * the last sentence they traded it with.
 *
 * Built only from that trader's public fills. A trader who hides amounts has
 * no quantities to add up, so Position, Avg. entry and PnL are null for them
 * — never zero, which would be a claim about their book.
 *
 * Average cost, like the paper ledger: a sale takes coins out at the running
 * average and leaves the average where it was.
 */
export interface ThesisRow {
  handle: string;
  /** Coins held now. Null when hidden. */
  held: number | null;
  /** Average cost of what is held, USD per coin. Null when hidden or flat. */
  avgEntry: number | null;
  /** Realised from sells. Null when hidden. */
  realisedUsd: number | null;
  /** The newest sentence they traded this coin with, if any. */
  sentence: string | null;
  lastTs: number;
  following: boolean;
}

export function thesisRows<T extends PublicTrade & { following?: boolean }>(trades: T[]): ThesisRow[] {
  const by = new Map<string, T[]>();
  for (const t of trades) {
    const list = by.get(t.handle);
    if (list) list.push(t);
    else by.set(t.handle, [t]);
  }

  const rows: ThesisRow[] = [];
  for (const [handle, list] of by) {
    const oldestFirst = [...list].sort((a, b) => a.ts - b.ts);
    const hidden = oldestFirst.some((t) => t.qty === null);
    let held = 0;
    let cost = 0;
    let realised = 0;
    for (const t of oldestFirst) {
      if (hidden || t.qty === null) break;
      if (t.side === "buy") {
        held += t.qty;
        cost += t.qty * t.price;
      } else {
        const out = Math.min(t.qty, held);
        const avg = held > 0 ? cost / held : 0;
        held -= out;
        cost -= out * avg;
        realised += t.realisedUsd ?? 0;
      }
    }
    /* Dust left by rounding is not a position. */
    if (held < 1e-9) {
      held = 0;
      cost = 0;
    }
    const newest = oldestFirst[oldestFirst.length - 1];
    const said = [...oldestFirst].reverse().find((t) => t.sentence)?.sentence ?? null;
    rows.push({
      handle,
      held: hidden ? null : held,
      avgEntry: hidden || held === 0 ? null : cost / held,
      realisedUsd: hidden ? null : realised,
      sentence: said,
      lastTs: newest.ts,
      following: oldestFirst.some((t) => t.following === true),
    });
  }
  return rows.sort((a, b) => b.lastTs - a.lastTs);
}
