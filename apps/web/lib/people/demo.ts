/**
 * DEMO TRADERS — invented people, for localhost only.
 *
 * The user's call, 26 Dec 2026: "for current use use 10 to 20 fake users and
 * fake user leaders but make sure that you also design the system for actual
 * users". CLAUDE.md's rule is that invented social proof is never rendered,
 * because a fabricated leaderboard is a claim about other people's returns.
 * Both hold at once like this:
 *
 *   - every invented person lives in THIS file and nowhere else;
 *   - DEMO (below) is on in development and off in a production build unless
 *     NEXT_PUBLIC_CIPHER_DEMO=1 is set on purpose, so cipherlabs.trade shows
 *     the real board and the real empty states;
 *   - every screen that shows them carries the "Demo traders" badge.
 *
 * The numbers are generated from each handle with a seeded random, so the
 * same person reads the same on every load and every screen. No Date.now():
 * times are "minutes ago" offsets, so the server render and the browser agree.
 */

import type { Trader, TraderClose, TraderPosition, TraderPost, TraderTrade } from "./types.ts";

export const DEMO =
  process.env.NEXT_PUBLIC_CIPHER_DEMO === "1" ||
  (process.env.NEXT_PUBLIC_CIPHER_DEMO !== "0" && process.env.NODE_ENV !== "production");

/** Real Solana coins, so a trade row opens a real chart in the terminal. */
const COINS: { symbol: string; mint: string }[] = [
  { symbol: "BONK", mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
  { symbol: "WIF", mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm" },
  { symbol: "POPCAT", mint: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr" },
  { symbol: "JUP", mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" },
  { symbol: "SOL", mint: "So11111111111111111111111111111111111111112" },
  { symbol: "RAY", mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R" },
  { symbol: "PENGU", mint: "2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv" },
  { symbol: "FARTCOIN", mint: "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump" },
  { symbol: "TRUMP", mint: "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN" },
  { symbol: "MEW", mint: "MEW1gQWJ3nEXg2qgERiKu7FAFj79PHvQVREQUzScPP5" },
];

/** [handle, display name, bio, style]. Style shapes the numbers: a sniper
    trades often and small, a swinger rarely and large, a degen loses a lot. */
const PEOPLE: [string, string, string, "sniper" | "swing" | "degen" | "steady"][] = [
  ["koji", "Koji", "Early on launches, out before the crowd. Small size, many shots.", "sniper"],
  ["marisol", "Marisol Vega", "Swing trades on coins with real volume. Patient.", "swing"],
  ["0xwren", "Wren", "I buy the dip I wrote down the night before.", "steady"],
  ["dunes", "Dunes", "Memes, momentum, and a stop on everything.", "sniper"],
  ["tessa_k", "Tessa K.", "Majors on weakness, memes on strength.", "steady"],
  ["baptiste", "Baptiste", "Ex-market maker. I trade liquidity, not stories.", "swing"],
  ["nightowl", "Night Owl", "Asia session only.", "degen"],
  ["ravi", "Ravi Menon", "Ten trades a week, written plan for each.", "steady"],
  ["lumen", "Lumen", "Graduations. Buy the migration, sell the pump.", "sniper"],
  ["halcyon", "Halcyon", "Slow money. Big targets.", "swing"],
  ["pixel_ape", "pixel ape", "Sizing small and sleeping fine.", "degen"],
  ["sora", "Sora", "If it holds the curve, I hold it.", "steady"],
  ["ironfern", "Iron Fern", "Stops at -15%, always.", "steady"],
  ["juno", "Juno", "Trend follower. Never catch knives.", "swing"],
  ["mako", "Mako", "Fast in, faster out.", "sniper"],
  ["quill", "Quill", "Writing every trade down since 2021.", "steady"],
  ["vesper", "Vesper", "Evening entries, morning exits.", "degen"],
  ["atlas", "Atlas", "Carrying bags so you do not have to.", "swing"],
];

/* Words for the demo posts. Written as traders talk, kept free of claims
   about real people or real projects. */
const THOUGHTS = [
  "Not chasing anything today. Volume is thin and the spreads say so.",
  "Rule I keep relearning: size down when you're angry.",
  "A stop is not a prediction. It's the price of being wrong.",
  "Watching graduations this week. The first hour after migration tells you everything.",
  "Took the loss, moved on. The next trade doesn't know about the last one.",
  "Best trades this month were the boring ones.",
  "If you refresh the chart every minute, the size is too big.",
  "Half off at 2x, let the rest ride. Every time.",
  "Writing tomorrow's levels tonight so I don't improvise at 3am.",
  "Liquidity first, story second.",
  "Sat on my hands all day. That's a position too.",
  "Green month. Same plan next month, smaller ego.",
  "Three red trades in a row means I stop for the day. Not a rule I break.",
  "Everyone's bullish in the group chat. That's usually my cue to take some off.",
];

const REPLIES = [
  "what was your stop on this?",
  "same entry here",
  "clean exit",
  "how do you size these?",
  "the patience on this one",
  "noted for tomorrow",
  "copied this, thank you",
  "this is the way",
  "needed to read this today",
  "sold too early again 😅",
];

function hash(s: string): number {
  let n = 2166136261;
  for (let i = 0; i < s.length; i++) n = Math.imul(n ^ s.charCodeAt(i), 16777619) >>> 0;
  return n;
}

/** mulberry32: small, fast, and the same sequence for the same seed. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function build([handle, name, bio, style]: (typeof PEOPLE)[number]): Trader {
  const r = rng(hash(handle));
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const between = (lo: number, hi: number) => lo + r() * (hi - lo);

  const shape = {
    sniper: { n: [60, 140], size: [40, 300], win: [0.45, 0.68], gain: [8, 140], loss: [6, 35], hold: [4, 60] },
    swing: { n: [14, 40], size: [800, 6000], win: [0.5, 0.75], gain: [20, 260], loss: [8, 30], hold: [600, 6000] },
    degen: { n: [40, 120], size: [50, 900], win: [0.25, 0.48], gain: [15, 400], loss: [20, 80], hold: [10, 300] },
    steady: { n: [20, 70], size: [150, 1500], win: [0.55, 0.8], gain: [6, 60], loss: [5, 18], hold: [60, 1400] },
  }[style];

  const closed = Math.round(between(shape.n[0], shape.n[1]));
  const winRate = between(shape.win[0], shape.win[1]);

  /* Every closed trade, oldest first: what went in, what came back. The
     headline numbers are summed from these, never typed in separately. */
  /* A position is built and unwound in pieces: `buys` fills in, `sells`
     fills out, over `hold` minutes. The pods count these pieces and the
     Timeline lists them, so the two always agree. */
  const closes: { usd: number; pnlPct: number; coin: (typeof COINS)[number]; ago: number; buys: number; sells: number; hold: number }[] = [];
  /* Spread over the last one to three months, newest a few minutes ago. */
  const span = Math.round(between(30, 90)) * 24 * 60;
  for (let i = 0; i < closed; i++) {
    const usd = Math.round(between(shape.size[0], shape.size[1]));
    const won = r() < winRate;
    const pnlPct = won ? between(shape.gain[0], shape.gain[1]) : -between(shape.loss[0], shape.loss[1]);
    const ago = Math.max(3, Math.round(span * Math.pow(1 - i / closed, 1.6) * between(0.92, 1)));
    const many = style === "swing" || style === "steady";
    closes.push({
      usd,
      pnlPct,
      coin: pick(COINS),
      ago,
      buys: 1 + Math.floor(between(0, many ? 5 : 2.6)),
      sells: 1 + Math.floor(between(0, many ? 6 : 3)),
      /* Never longer than the gap since the previous close, so positions
         run one after another and a coin is never held twice at once. */
      hold: Math.max(2, Math.round(Math.min(between(shape.hold[0], shape.hold[1]), ((closes[i - 1]?.ago ?? ago + 1440) - ago) * 0.8))),
    });
  }
  const wins = closes.filter((c) => c.pnlPct > 0).length;
  const earnedUsd = Math.round(closes.reduce((s, c) => s + (c.usd * c.pnlPct) / 100, 0));

  /* The equity line: cumulative profit after each close, thinned to 40 points. */
  let run = 0;
  const all = closes.map((c) => (run += (c.usd * c.pnlPct) / 100));
  const equity = Array.from({ length: 40 }, (_, i) => all[Math.floor((i / 39) * (all.length - 1))] ?? 0);

  const copiers = earnedUsd > 0 ? Math.round(between(4, 260)) : Math.round(between(0, 12));
  /* What copying them made other people: their result, scaled by how many
     copied and how much smaller copiers size. Negative when they lost. */
  const madeCopiersUsd = Math.round(earnedUsd * copiers * between(0.002, 0.009));
  const feesEarnedUsd = madeCopiersUsd > 0 ? Math.round(madeCopiersUsd * 0.1) : 0;

  /* Split a sum into n uneven pieces that add back up to it. */
  const pieces = (sum: number, n: number) => {
    const w = Array.from({ length: n }, () => between(0.6, 1.4));
    const total = w.reduce((x, y) => x + y, 0);
    return w.map((x) => (sum * x) / total);
  };
  /* Every fill of the twelve latest positions, newest first. Buys spread
     over the first half of the hold; sells over the last stretch, the final
     one at the moment the position closed. A sell's percent is against the
     average cost, which is the same for every piece of one position. */
  const recent: TraderTrade[] = closes
    .slice(-12)
    .flatMap((c, i) => {
      const out = c.usd * (1 + c.pnlPct / 100);
      const buys = pieces(c.usd, c.buys).map(
        (usd, k): TraderTrade => ({
          id: `${handle}-b${i}-${k}`,
          symbol: c.coin.symbol,
          mint: c.coin.mint,
          side: "buy",
          usd: Math.round(usd),
          pnlPct: null,
          agoMin: c.ago + c.hold - Math.round((k * c.hold * 0.5) / c.buys),
        }),
      );
      const sells = pieces(out, c.sells).map(
        (usd, k): TraderTrade => ({
          id: `${handle}-s${i}-${k}`,
          symbol: c.coin.symbol,
          mint: c.coin.mint,
          side: "sell",
          usd: Math.round(usd),
          pnlPct: c.pnlPct,
          agoMin: c.ago + Math.round(((c.sells - 1 - k) * c.hold * 0.3) / c.sells),
        }),
      );
      return [...buys, ...sells];
    })
    .sort((x, y) => x.agoMin - y.agoMin);

  const top = [...closes]
    .sort((a, b) => (b.usd * b.pnlPct) - (a.usd * a.pnlPct))
    .slice(0, 4)
    .map((c) => ({ symbol: c.coin.symbol, mint: c.coin.mint, profitUsd: Math.round((c.usd * c.pnlPct) / 100), pnlPct: c.pnlPct }));

  /* Coins held now: a handful of real coins.
     No prices are invented: a holding shows dollars in and dollars now. */
  const shuffled = [...COINS].sort(() => r() - 0.5);
  const holding = Math.round(between(5, 10));
  const positions: TraderPosition[] = shuffled.slice(0, holding).map((c, i) => {
    const investedUsd = Math.round(between(shape.size[0], shape.size[1]));
    const valueUsd = investedUsd * (1 + between(-0.45, r() < 0.5 ? 0.4 : 2.2));
    return { mint: c.mint, symbol: c.symbol, kind: "token", investedUsd, valueUsd };
  });

  const closedList: TraderClose[] = closes
    .slice(-30)
    .reverse()
    .map((c, i) => ({
      id: `${handle}-c${i}`,
      mint: c.coin.mint,
      symbol: c.coin.symbol,
      investedUsd: c.usd,
      returnedUsd: c.usd * (1 + c.pnlPct / 100),
      holdMin: c.hold,
      agoMin: c.ago,
      buys: c.buys,
      sells: c.sells,
    }));

  /* Posts: a pinned all-time chart, then thoughts, results and weekly lines. */
  const followers = Math.round(copiers * between(3, 14) + between(10, 300));
  const replies = (): TraderPost["comments"] =>
    Array.from({ length: Math.floor(between(0, 5)) }, (_, k) => ({
      handle: pick(PEOPLE.filter((p) => p[0] !== handle))[0],
      text: pick(REPLIES),
      agoMin: 5 + k * Math.round(between(10, 200)),
    }));
  const likes = () => Math.round(followers * between(0.03, 0.25));
  const posts: TraderPost[] = [
    {
      id: `${handle}-p0`,
      kind: "chart",
      caption: "Every closed trade since I started on Cipher. Pinned so nobody has to ask.",
      agoMin: span,
      pinned: true,
      likes: likes(),
      comments: replies(),
      chart: { label: "All time", points: equity, totalUsd: earnedUsd },
    },
  ];
  const count = Math.round(between(8, 17));
  for (let i = 1; i <= count; i++) {
    const ago = Math.round((span / count) * (i - 0.5) * between(0.7, 1));
    const roll = r();
    if (roll < 0.42) {
      posts.push({ id: `${handle}-p${i}`, kind: "thought", caption: pick(THOUGHTS), agoMin: ago, likes: likes(), comments: replies() });
    } else if (roll < 0.84) {
      const c = closes[Math.floor(between(0, closes.length))];
      const won = c.pnlPct > 0;
      posts.push({
        id: `${handle}-p${i}`,
        kind: "trade",
        caption: won
          ? pick([`Out of ${c.coin.symbol}. Plan worked, no notes.`, `Took profit on ${c.coin.symbol}.`, `${c.coin.symbol} hit the target I set before entering.`])
          : pick([`Stopped out of ${c.coin.symbol}. Small loss, as planned.`, `${c.coin.symbol} didn't work. Stop did its job.`]),
        agoMin: ago,
        likes: likes(),
        comments: replies(),
        trade: { symbol: c.coin.symbol, mint: c.coin.mint, side: "sell", usd: c.usd, pnlPct: c.pnlPct, pnlUsd: (c.usd * c.pnlPct) / 100 },
      });
    } else {
      /* A different stretch of the line per post, newest posts on the latest. */
      const from = Math.max(0, Math.min(30, Math.round(30 * (1 - i / count))));
      const pts = equity.slice(from, from + 10);
      const week = pts[pts.length - 1] - pts[0];
      posts.push({
        id: `${handle}-p${i}`,
        kind: "chart",
        caption: week >= 0 ? "Week in review. Kept the losers small." : "Rough week. Back to smaller size.",
        agoMin: ago,
        likes: likes(),
        comments: replies(),
        chart: { label: "This week", points: pts.map((p) => p - pts[0]), totalUsd: Math.round(week) },
      });
    }
  }
  posts.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || a.agoMin - b.agoMin);

  return {
    handle,
    name,
    bio,
    demo: true,
    posts,
    positions,
    closed: closedList,
    joinedDaysAgo: Math.round(between(40, 400)),
    followers,
    following: Math.round(between(5, 120)),
    copiers,
    trades: closed,
    wins,
    earnedUsd,
    madeCopiersUsd,
    feesEarnedUsd,
    avgHoldMin: Math.round(between(shape.hold[0], shape.hold[1])),
    equity,
    recent,
    top,
  };
}

export const DEMO_TRADERS: Trader[] = PEOPLE.map(build);

export function demoTrader(handle: string): Trader | null {
  return DEMO ? (DEMO_TRADERS.find((t) => t.handle === handle) ?? null) : null;
}
