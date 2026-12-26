/**
 * A trader as the leaderboard and the profile page draw them.
 *
 * One shape for both sources: the demo people in demo.ts today, and real
 * cipher users through /api/social/leaders and /api/social/profile once they
 * trade. The screens only ever see this, so switching the source changes no
 * screen. See source.ts for how a real user is mapped into it.
 */

export interface TraderTrade {
  id: string;
  symbol: string;
  mint: string;
  side: "buy" | "sell";
  usd: number;
  /** Only on a sell: what the round trip made, as a percent. */
  pnlPct: number | null;
  /** Minutes before now. */
  agoMin: number;
}

/**
 * A post on a trader's profile (27 Dec 2026, the user: "under post have their
 * feed and thoughts or photo or video"). The art a post shows depends on its
 * kind; the caption is always the trader's own words.
 *
 *   thought   words only, drawn large on the person's colour
 *   trade     a closed or opened trade, drawn as a result card
 *   chart     a profit line over a period
 *   photo     an uploaded picture (media.url)
 *   video     an uploaded clip (media.url, media.poster)
 *
 * cipher: photo and video render, but nothing uploads yet. That needs a
 * posts table and file storage; real users' posts today are their Sana
 * sentences, attached to the trade they placed.
 */
export interface TraderPost {
  id: string;
  kind: "thought" | "trade" | "chart" | "photo" | "video";
  caption: string;
  agoMin: number;
  pinned?: boolean;
  /** Null when cipher has no likes for this post (real users, for now). */
  likes: number | null;
  comments: { handle: string; text: string; agoMin: number }[] | null;
  trade?: { symbol: string; mint: string; side: "buy" | "sell"; usd: number; pnlPct: number | null; pnlUsd: number | null };
  chart?: { label: string; points: number[]; totalUsd: number };
  media?: { url: string; poster?: string };
}

/** A coin they hold now. Value is null when cipher has no live price for it. */
export interface TraderPosition {
  mint: string;
  symbol: string;
  kind: "token" | "perp";
  investedUsd: number;
  valueUsd: number | null;
}

/** A position they have fully sold. */
export interface TraderClose {
  id: string;
  mint: string;
  symbol: string;
  investedUsd: number;
  returnedUsd: number;
  holdMin: number | null;
  agoMin: number;
  /**
   * How many fills built and unwound it. A position bought in six pieces and
   * sold in eight is ONE result: profit is everything out minus everything
   * in, and the percent is that over everything in. No single fill has a
   * percent of its own worth showing; see position-pod.tsx.
   */
  buys: number;
  sells: number;
}

export interface Trader {
  handle: string;
  name: string;
  bio: string;
  /** True for the invented people in demo.ts. Every screen badges them. */
  demo: boolean;
  /* Null below = not known for this person (a real user cipher has not
     measured yet, or one who hides amounts). Screens show "—". */
  joinedDaysAgo: number | null;
  followers: number;
  following: number;
  /** People copying them right now. */
  copiers: number | null;
  /** Closed trades: the sample size. */
  trades: number;
  /** Closed trades that booked a profit. Win rate is wins / trades. */
  wins: number;
  /** Their own realised profit. */
  earnedUsd: number | null;
  /** What copying them made other people. Negative when it cost them. */
  madeCopiersUsd: number | null;
  /** Their 10% share of copier profit, above the high-water mark. */
  feesEarnedUsd: number | null;
  avgHoldMin: number | null;
  /** Cumulative profit, oldest first. */
  equity: number[];
  recent: TraderTrade[];
  posts: TraderPost[];
  positions: TraderPosition[];
  closed: TraderClose[];
  /** Their four best closes. */
  top: { symbol: string; mint: string; profitUsd: number; pnlPct: number }[];
}

export const winRate = (t: Pick<Trader, "wins" | "trades">) => (t.trades > 0 ? (t.wins / t.trades) * 100 : 0);

/** A win rate means little on a handful of trades: the board needs 20. */
export const MIN_TRADES_FOR_RATE = 20;

export function holdLabel(min: number): string {
  if (min < 60) return `${min}m`;
  if (min < 48 * 60) return `${Math.round(min / 60)}h`;
  return `${Math.round(min / 1440)}d`;
}

export function agoLabel(min: number): string {
  if (min < 60) return `${Math.max(1, min)}m ago`;
  if (min < 24 * 60) return `${Math.round(min / 60)}h ago`;
  return `${Math.round(min / 1440)}d ago`;
}
