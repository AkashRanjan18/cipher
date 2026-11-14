/**
 * The order spec.
 *
 * This is the contract every other component speaks: the compiler produces
 * it, the readback renders it, the user approves it, the trigger engine
 * evaluates it, and the executor fills it. Nothing downstream ever sees the
 * original sentence.
 *
 * It lives in packages/shared rather than in apps/web because the trigger
 * engine will be a separate service. If that service ends up in Rust, this
 * file stays the source of truth and the Rust types are generated from it.
 *
 * Versioned from day one. An armed order can outlive several deploys, so a
 * spec written today must still be readable when the shape changes.
 */

export const ORDER_SPEC_VERSION = 1;

/**
 * How much. Kept as a tagged union rather than a bare number because
 * "sell a third" and "sell $500" and "sell 1000 tokens" are three different
 * questions and collapsing them loses the user's actual intent.
 */
export type Amount =
  | { kind: "usd"; value: number }
  | { kind: "tokens"; value: number }
  /** 0-100. Of the position at the moment the rule fires, not at arm time. */
  | { kind: "percentOfPosition"; value: number };

/**
 * What has to happen for a rule to fire.
 *
 * `priceMultiple` and `drawdownFromEntry` are both relative to the FILL price
 * of the entry, which is not known until the entry executes. A rule is armed
 * with the reference unresolved and bound at fill time.
 */
export type Trigger =
  /** 2 = "at 2x". Relative to entry fill. */
  | { kind: "priceMultiple"; value: number }
  /** An absolute price in USD. */
  /**
   * `direction` is which way the price has to travel to reach it, fixed when
   * the order is placed against the price AT THAT MOMENT. Without it the
   * engine infers the direction from the entry price — right for an exit
   * placed with its buy, and wrong for one placed later on a position that
   * has since moved: see resolve() in triggers/engine.ts.
   */
  | { kind: "priceAbsolute"; value: number; direction?: "above" | "below" }
  /** 50 = "stop at -50%". Relative to entry fill. */
  | { kind: "drawdownFromEntry"; percent: number }
  /** 40 = "trail 40% off the high". High-water mark resets if the position goes flat. */
  | { kind: "trailingStop"; percent: number }
  /** Gap-proof: time moves continuously, price does not. */
  | { kind: "timeAbsolute"; iso: string }
  | { kind: "duration"; seconds: number };

export interface ExitRule {
  id: string;
  trigger: Trigger;
  amount: Amount;
}

export interface Entry {
  side: "buy" | "sell";
  /**
   * A resting entry. Null means fill now.
   *
   * "Buy $500 of SOL at $95" is not a market order with a note attached — it
   * is an order that does not exist until the price arrives. On an AMM there
   * is no book to rest it in, so "limit" means the trigger engine watches and
   * fires a market swap when it crosses; what makes it a real limit order
   * rather than a delayed market order is the swap's minimumOutAmount, set
   * FROM THIS PRICE rather than from a slippage percentage. It fills at-or-
   * better or it reverts, and the only failure mode left is "no fill" — which
   * is exactly what a CEX limit does when price never reaches you.
   *
   * Only price triggers make sense here. A time-triggered entry is a scheduled
   * buy, which is a different product decision and is not one cipher has made.
   */
  trigger: Trigger | null;
  /** Whatever the user said — "bonk". Resolved to a mint before arming. */
  token: string;
  /** Set once the token is resolved; null means unresolved. */
  mint: string | null;
  amount: Amount;
  /** 300 = 3%. Defaulted by the compiler when unstated. */
  slippageBps: number;
  /** Jito bundle rather than the public mempool. */
  privateSubmission: boolean;
  /**
   * How hard to push for a block, and what to pay the builder to take you.
   *
   * These two and `slippageBps` and `privateSubmission` are the whole of
   * cipher's first differentiator on spot: the knobs Photon and BullX expose
   * as settings most people set wrong, and that fomo does not expose at all.
   * They were the reason for the prompt bar and they were the two of the five
   * that the grammar silently threw away — "buy $500 of bonk with a high
   * priority fee" armed an order with an ordinary fee and said nothing.
   *
   * NAMED SPEEDS RATHER THAN LAMPORTS, because nobody knows what a good
   * priority fee is in lamports and the right number changes with congestion.
   * The executor resolves a name to a figure at submission time, when it can
   * see what the network is actually charging; a number chosen at arm time is
   * already stale by the time a resting order fires, which could be days.
   *
   * `tipSol` is different and is a real number, because a Jito tip is a
   * direct bid against other bundles in the same auction and the user naming
   * "0.001 SOL" means exactly that.
   */
  priority: "normal" | "high" | "turbo";
  /** Jito tip in SOL. Null means the executor picks. Only read when private. */
  tipSol: number | null;
}

export interface OrderSpec {
  version: typeof ORDER_SPEC_VERSION;
  entry: Entry | null;
  exits: ExitRule[];
  /** Which path produced this — useful for measuring how often the model is needed. */
  source: "grammar" | "model";
  /** Anything understood but not actionable, surfaced in the readback. */
  warnings: string[];
  /**
   * Numbers the compiler read on the user's behalf and turned into something
   * else — a market cap into a price, "when it drops 10%" into a level.
   *
   * NOT WARNINGS, and the difference is load-bearing. A warning means part of
   * the sentence was not acted on, and an order carrying one is refused rather
   * than armed. A conversion means every part WAS acted on, just not in the
   * form it was said — so the half-read guard has to count those numbers as
   * placed, and the readback has to say what they became. Before this field
   * existed, both conversions shipped on 24 Sep 2026 compiled correctly and
   * were then refused in production: the guard saw "128.8M" and "10%" said,
   * found neither in the order, and concluded half the sentence was lost.
   */
  conversions?: Conversion[];
}

export interface Conversion {
  /** The numbers the user actually said that this conversion accounts for. */
  said: number[];
  /** What they became, in the user's own terms, for the readback. */
  /** Empty when there is nothing worth saying — "take profit 1" is a label. */
  note: string;
}

/** Defaults applied when the sentence doesn't say. Every one is a decision. */
export const DEFAULTS = {
  /** 3%. Tight enough to refuse a bad fill, loose enough to land on a moving memecoin. */
  slippageBps: 300,
  /** Private by default: the user did not ask to be sandwiched. */
  privateSubmission: true,
  /** Ordinary speed. "High" and "turbo" cost real money and are opt-in. */
  priority: "normal",
  /** Null, not zero: zero is a bid of nothing, null is "you decide". */
  tipSol: null,
} as const;
