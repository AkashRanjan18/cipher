/**
 * ONE TRADER'S TIMELINE, for the Trades tab of their profile (27 Dec 2026,
 * the user: "in that trades I want timeline", after looking at fomo's feed).
 *
 * fomo's feed mixes trades, closed positions, theses and profit milestones
 * from everyone. On a profile it is one person, so the timeline is their
 * life as a trader, newest first:
 *
 *   trade      a buy, or a sell that did not finish a position
 *   closed     the sell that took a position to zero, drawn as one result
 *              across all its fills (position-pod.tsx)
 *   milestone  their total profit passing a round number
 *
 * Posts stay in the Posts tab. Times are minutes before now.
 */

import type { Trader } from "./types.ts";

export interface TimelineItem {
  id: string;
  kind: "trade" | "closed" | "milestone";
  agoMin: number;
  /** Dollars the item is about, for the size filter. */
  usd: number;
  trade?: { side: "buy" | "sell"; symbol: string; mint: string; usd: number; pnlPct: number | null };
  closed?: { symbol: string; mint: string; inUsd: number; outUsd: number; buys: number; sells: number; holdMin: number | null };
  milestone?: { usd: number };
}

export function traderTimeline(t: Trader): TimelineItem[] {
  /* The sell that closed a position is drawn as its pod, not twice. */
  const closedAt = new Set(t.closed.map((c) => `${c.mint}@${c.agoMin}`));
  const items: TimelineItem[] = [
    ...t.recent
      .filter((r) => !(r.side === "sell" && closedAt.has(`${r.mint}@${r.agoMin}`)))
      .map(
        (r): TimelineItem => ({
          id: `tl-${r.id}`,
          kind: "trade",
          agoMin: r.agoMin,
          usd: r.usd,
          trade: { side: r.side, symbol: r.symbol, mint: r.mint, usd: r.usd, pnlPct: r.pnlPct },
        }),
      ),
    ...t.closed.map(
      (c): TimelineItem => ({
        id: `tl-${c.id}`,
        kind: "closed",
        agoMin: c.agoMin,
        usd: c.investedUsd,
        closed: { symbol: c.symbol, mint: c.mint, inUsd: c.investedUsd, outUsd: c.returnedUsd, buys: c.buys, sells: c.sells, holdMin: c.holdMin },
      }),
    ),
  ];

  /* Every round number the running profit crossed, dated to the close that
     carried it over. Walked oldest first. */
  const step = (t.earnedUsd ?? 0) >= 50_000 ? 25_000 : (t.earnedUsd ?? 0) >= 10_000 ? 5_000 : 1_000;
  /* The list holds the latest closes, not all of them: start the walk from
     what total profit was before the oldest one shown, so "passed $X" is
     about their real total. */
  const listed = t.closed.reduce((s, c) => s + c.returnedUsd - c.investedUsd, 0);
  let run = (t.earnedUsd ?? listed) - listed;
  let best = Math.max(0, Math.floor(run / step) * step);
  for (const c of [...t.closed].reverse()) {
    run += c.returnedUsd - c.investedUsd;
    const passed = Math.floor(run / step) * step;
    if (passed > best && passed > 0) {
      best = passed;
      items.push({ id: `tl-m-${c.id}`, kind: "milestone", agoMin: c.agoMin, usd: passed, milestone: { usd: passed } });
    }
  }
  /* Same minute: the milestone sits above the close that earned it. */
  const order = { milestone: 0, closed: 1, trade: 2 };
  return items.sort((a, b) => a.agoMin - b.agoMin || order[a.kind] - order[b.kind]);
}
