"use client";

import { useEffect, useState } from "react";
import { fetchLeaders, type PublicProfile } from "@/lib/social/client";
import type { Leader } from "@/lib/social/leaders";
import { poll } from "@/components/trade/poll";
import { DEMO, DEMO_TRADERS } from "./demo";
import type { Trader, TraderClose, TraderPosition, TraderPost } from "./types";

/**
 * WHERE THE PEOPLE COME FROM. The only file that knows there are two sources.
 *
 *   DEMO on   the invented traders in demo.ts (localhost)
 *   DEMO off  real cipher users: /api/social/leaders for the board, and
 *             /api/social/profile for a page, mapped into the same Trader
 *
 * A real user's own profit, copier count and hold time are not measured by
 * the server yet, so they map to null and the screens print "—" rather than
 * a number nobody computed. Filling them is server work, not screen work.
 */

/** The board's row as the screens draw it. */
export function fromLeader(l: Leader): Trader {
  return {
    handle: l.handle,
    name: l.displayName ?? `@${l.handle}`,
    bio: "",
    demo: false,
    joinedDaysAgo: null,
    followers: 0,
    following: 0,
    copiers: l.takers,
    trades: l.closes,
    wins: Math.round((l.winPct / 100) * l.closes),
    earnedUsd: null,
    madeCopiersUsd: l.profitUsd,
    feesEarnedUsd: l.profitUsd > 0 ? l.profitUsd * 0.1 : 0,
    avgHoldMin: null,
    equity: [],
    recent: [],
    posts: [],
    positions: [],
    closed: [],
    top: [],
  };
}

/**
 * Holdings and finished positions, replayed from fills oldest first.
 *
 * Average cost: a buy adds its dollars to the cost, a sell removes the sold
 * share of it. A mint whose quantity returns to zero is a close. Fills with
 * hidden amounts carry no quantity and are skipped, so a trader who hides
 * amounts shows no positions rather than wrong ones.
 *
 * cipher: value is null — the profile route returns no live prices. Pricing
 * the holdings is one batched Jupiter call in the route when it is wanted.
 */
function replay(trades: PublicProfile["trades"], symbolOf: (mint: string) => string) {
  const open = new Map<string, { qty: number; cost: number; since: number; buys: number; sells: number; in: number; out: number }>();
  const closed: TraderClose[] = [];
  for (const t of [...trades].sort((a, b) => a.ts - b.ts)) {
    if (t.qty === null || t.valueUsd === null) continue;
    const p = open.get(t.mint) ?? { qty: 0, cost: 0, since: t.ts, buys: 0, sells: 0, in: 0, out: 0 };
    if (t.side === "buy") {
      /* A fresh position after a full exit starts its own counts. */
      if (p.qty <= 0) Object.assign(p, { since: t.ts, buys: 0, sells: 0, in: 0, out: 0, cost: 0 });
      p.buys += 1;
      p.qty += t.qty;
      p.cost += t.valueUsd;
      p.in += t.valueUsd;
    } else if (p.qty > 0) {
      const share = Math.min(1, t.qty / p.qty);
      p.qty -= t.qty;
      p.cost -= p.cost * share;
      p.sells += 1;
      p.out += t.valueUsd;
      if (p.qty <= 1e-9) {
        closed.push({
          id: t.id,
          mint: t.mint,
          symbol: symbolOf(t.mint),
          /* Everything in versus everything out, across every fill. */
          investedUsd: p.in,
          returnedUsd: p.out,
          buys: p.buys,
          sells: p.sells,
          holdMin: Math.round((t.ts - p.since) / 60_000),
          agoMin: Math.max(0, Math.round((Date.now() - t.ts) / 60_000)),
        });
        p.qty = 0;
        p.cost = 0;
      }
    }
    open.set(t.mint, p);
  }
  const positions: TraderPosition[] = [...open.entries()]
    .filter(([, p]) => p.qty > 1e-9)
    .map(([mint, p]) => ({ mint, symbol: symbolOf(mint), kind: "token", investedUsd: p.cost, valueUsd: null }));
  return { positions, closed: closed.reverse() };
}

/** A real profile page, from the fills the server summed. */
export function fromProfile(p: PublicProfile, symbolOf: (mint: string) => string): Trader {
  const { profile, stats, trades } = p;
  /* The equity line is the running sum of realised dollars, oldest first. */
  let run = 0;
  const equity = [...trades]
    .reverse()
    .filter((t) => t.side === "sell" && t.realisedUsd !== null)
    .map((t) => (run += t.realisedUsd ?? 0));
  const sells = trades.filter((t) => t.side === "sell" && t.realisedPct !== null);
  return {
    handle: profile.handle,
    name: profile.displayName ?? `@${profile.handle}`,
    bio: "",
    demo: false,
    joinedDaysAgo: null,
    followers: stats.followers,
    following: stats.following,
    copiers: null,
    trades: stats.sells,
    wins: stats.wins,
    earnedUsd: stats.realisedUsd,
    madeCopiersUsd: null,
    feesEarnedUsd: null,
    avgHoldMin: null,
    equity: equity.length > 1 ? [0, ...equity] : [],
    ...replay(trades, symbolOf),
    /* A real user's posts are the sentences they traded on, for now, under a
       pinned all-time profit line once there are two closes to draw. */
    posts: [
      ...(equity.length > 1 && stats.realisedUsd !== null
        ? [
            {
              id: `${profile.handle}-pinned`,
              kind: "chart",
              caption: "Every closed trade on Cipher, added up.",
              agoMin: 0,
              pinned: true,
              likes: null,
              comments: null,
              chart: { label: "All time", points: [0, ...equity], totalUsd: stats.realisedUsd },
            } satisfies TraderPost,
          ]
        : []),
      ...trades
      .filter((t) => t.sentence)
      .map(
        (t): TraderPost => ({
          id: t.id,
          kind: "trade",
          caption: t.sentence ?? "",
          agoMin: Math.max(0, Math.round((Date.now() - t.ts) / 60_000)),
          likes: null,
          comments: null,
          trade: {
            symbol: symbolOf(t.mint),
            mint: t.mint,
            side: t.side,
            usd: t.valueUsd ?? 0,
            pnlPct: t.side === "sell" ? t.realisedPct : null,
            pnlUsd: t.side === "sell" ? t.realisedUsd : null,
          },
        }),
      ),
    ],
    recent: trades.map((t) => ({
      id: t.id,
      symbol: symbolOf(t.mint),
      mint: t.mint,
      side: t.side,
      usd: t.valueUsd ?? 0,
      pnlPct: t.side === "sell" ? t.realisedPct : null,
      /* Loaded in the browser after the page, so the clock is the browser's. */
      agoMin: Math.max(0, Math.round((Date.now() - t.ts) / 60_000)),
    })),
    top: [...sells]
      .sort((a, b) => (b.realisedUsd ?? 0) - (a.realisedUsd ?? 0))
      .slice(0, 4)
      .filter((t) => (t.realisedUsd ?? 0) > 0)
      .map((t) => ({ symbol: symbolOf(t.mint), mint: t.mint, profitUsd: t.realisedUsd ?? 0, pnlPct: t.realisedPct ?? 0 })),
  };
}

/** The board: every trader there is, unsorted. Null while loading or failed. */
export function useTraders(): { traders: Trader[] | null; failed: boolean; demo: boolean } {
  const [traders, setTraders] = useState<Trader[] | null>(DEMO ? DEMO_TRADERS : null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (DEMO) return;
    let live = true;
    const pull = () =>
      void fetchLeaders().then((r) => {
        if (!live) return;
        if (r) setTraders(r.map(fromLeader));
        setFailed(!r);
      });
    pull();
    const stop = poll(pull, 30_000);
    return () => {
      live = false;
      stop();
    };
  }, []);
  return { traders, failed, demo: DEMO };
}
