import { newId, SPREAD_BPS } from "@cipher/shared";
import type { Amount } from "@cipher/shared";

/**
 * The paper account.
 *
 * A real ledger with imaginary money. Every rule in here is the rule cipher
 * will actually charge and enforce — the commission schedule from CLAUDE.md,
 * a spread on the fill, average cost basis, and a hard refusal to overdraw.
 * Only the funding is fictional.
 *
 * That is the entire point of it. A demo that fills at the mid, charges
 * nothing and lets you sell tokens you do not own teaches habits that lose
 * money the day the relayer is wired up. This one should feel slightly worse
 * than free, because trading is.
 *
 * Pure by construction: no React, no localStorage, no clock beyond what is
 * passed in. The money math is the part that has to be testable without a
 * browser, so it does not get to touch one.
 *
 * cipher: single market, SOL/USDT. Multi-asset means holdings becomes a map
 * keyed by mint and cost basis moves inside it; nothing else here changes.
 */

/**
 * How far over the cash a buy may land and still be affordable: a millionth
 * of a dollar. Budget -> quantity -> cost is a float round trip, and spending
 * an exact balance came back ~1e-12 over it about one time in fourteen, so
 * "$4" was refused with "That needs $4.00 with the fee and you have $4.00."
 */
const CASH_EPS = 1e-6;

/** Below this many SOL the position is flat. Floating point never lands on 0. */
export const DUST = 1e-9;

/**
 * A remainder worth less than this is a crumb, not a position.
 *
 * Selling in USD means rounding to the cent and converting back to a
 * quantity, which leaves a few millionths of a SOL behind. That remainder is
 * above DUST, so the position never goes flat, the cost basis never resets,
 * and the card claims an open position worth two hundredths of a cent —
 * which can never be closed, because the fee floor to sell it is $0.95.
 *
 * A cent is deliberately far below anything a rounding remainder can reach
 * and far below anything a person would call a position, so this can never
 * swallow size someone meant to keep.
 */
export const CRUMB_USD = 0.01;

export interface Fill {
  id: string;
  /** Unix seconds. Passed in, never read from a clock in here. */
  ts: number;
  /**
   * WHICH COIN. The mint, never the symbol.
   *
   * A fill without this was only ever readable because the ledger held one
   * asset. Anyone can mint a token called SOL for a couple of dollars, so the
   * symbol is a display string and the mint is the identity — the same rule
   * the trigger engine already keys on.
   */
  mint: string;
  side: "buy" | "sell";
  /** Units of the token. */
  qty: number;
  /** USD per unit, after spread. */
  price: number;
  feeUsd: number;
  /** Realised P&L booked by this fill. Always 0 on a buy. */
  realisedUsd: number;
  squawk: string;
  source: "ticket" | "sana";
}

export interface Position {
  /** Units held. */
  qty: number;
  /**
   * Weighted average cost per unit, USD, INCLUDING the fee paid to acquire
   * it. See execute() for why the fee belongs in here.
   */
  costBasis: number;
}

export interface Account {
  usdc: number;
  /**
   * WHAT IS HELD, KEYED BY MINT. Absent means flat; there is no zero row.
   *
   * This was `sol: number` and `costBasis: number` — one shelf — and it is
   * the reason cipher could list every coin on Solana and trade exactly one
   * of them. Every ticket outside SOL was disabled by a guard that existed
   * only because a buy would otherwise have credited `sol` whatever the user
   * clicked: pay for Bitcoin, receive Solana.
   *
   * A record rather than an array because every operation here is a lookup by
   * mint, and an array would make each one a scan and each write a splice.
   */
  positions: Record<string, Position>;
  /** Booked P&L from closed size, across every market. Does not move with the market. */
  realisedUsd: number;
  /** Everything cipher has charged. Kept separate so it is always visible. */
  feesUsd: number;
  /** Newest last. */
  fills: Fill[];
  /** What was paid in, so return-on-deposit survives any number of trades. */
  depositedUsd: number;
  /**
   * Taken off every fee: REFERRAL_DISCOUNT when this account signed up with
   * someone's code, absent otherwise. Carried ON the account so the ticket's
   * preview, Sana, the server and the worker all charge the same fee without
   * each looking it up.
   */
  feeDiscount?: number;
}

export function openAccount(depositUsd: number): Account {
  return {
    usdc: depositUsd,
    positions: {},
    realisedUsd: 0,
    feesUsd: 0,
    fills: [],
    depositedUsd: depositUsd,
  };
}

const FLAT: Position = { qty: 0, costBasis: 0 };

/**
 * What is held in one market. Flat when nothing is.
 *
 * Every read goes through here rather than touching `positions` directly, so
 * "no row" and "zero" are the same answer everywhere. The alternative is a
 * dozen call sites each remembering `?? { qty: 0, costBasis: 0 }`, and the
 * one that forgets throws on a market the user has never traded.
 */
export function positionOf(a: Account, mint: string): Position {
  return a.positions[mint] ?? FLAT;
}

/** Every market with something in it. */
export function heldMints(a: Account): string[] {
  return Object.keys(a.positions);
}

/**
 * cipher's fee: fomo's published schedule, exactly (the user's call, 29 Sep
 * 2026). From fomo's help centre, "Trading fees on fomo":
 *
 *   under 5 USDC          a flat 0.10 USDC
 *   5 to 47.50 USDC       2% of the order value
 *   47.50 to 190 USDC     a flat 0.95 USDC
 *   190 USDC and above    0.50% per trade
 *
 *   select major tokens   0.05% per trade; "orders under 1,000 USDC are
 *                         charged a flat minimum fee of no more than 0.50
 *                         USDC" — read here as the ordinary band, capped
 *                         at $0.50, which meets 0.05% exactly at $1,000
 *
 * The bands meet at their edges (5 × 2% = 0.10, 47.50 × 2% = 0.95, 190 ×
 * 0.5% = 0.95), so the fee never jumps as an order grows by a cent — and the
 * total cost of a trade rises smoothly with its size, which is what lets
 * notionalForBudget() solve "$500 spends $500" on any band.
 *
 * This replaced "$0.95 under $200, 0.5% above" (19 Sep 2026), which CLAUDE.md
 * described as matching fomo and did not: a $5 buy cost $0.95 here and $0.10
 * there, and SOL paid 0.5% here and 0.05% there.
 */
export function feeFor(notionalUsd: number, mint?: string): number {
  const n = notionalUsd;
  if (!(n > 0)) return 0;
  const regular = n < 5 ? 0.1 : n < 47.5 ? n * 0.02 : n < 190 ? 0.95 : n * FEE_RATE;
  if (mint !== undefined && MAJOR_MINTS.has(mint)) {
    return n >= 1_000 ? n * MAJOR_FEE_RATE : Math.min(0.5, regular);
  }
  return regular;
}

/**
 * The majors fomo charges 0.05% on. fomo's page says "select major tokens"
 * without naming them; the user saw Bitcoin, Ethereum and Solana, and these
 * are those three as cipher trades them on Solana — native SOL and the
 * Portal-bridged BTC and ETH listed in lib/chain/markets.ts. Written out
 * rather than imported: this file stays free of network code by design.
 */
export const MAJOR_MINTS = new Set([
  "So11111111111111111111111111111111111111112", // SOL
  "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh", // BTC (Portal WBTC)
  "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", // ETH (Portal WETH)
]);
export const MAJOR_FEE_RATE = 0.0005;

/** An invitee's discount. */
export const REFERRAL_DISCOUNT = 0.1;
/**
 * What a referrer earns of the fee paid: people they brought, people THOSE
 * brought, and one level more. Axiom's structure; see lib/social/referrals.ts.
 */
export const LEVEL_SHARES = [0.3, 0.03, 0.02] as const;

/** The fee this account actually pays: feeFor(), less any referral discount. */
export function feeForAccount(a: Pick<Account, "feeDiscount">, notionalUsd: number, mint?: string): number {
  return feeFor(notionalUsd, mint) * (1 - (a.feeDiscount ?? 0));
}

/** 0.50% from 190 USDC up, on everything that is not a major. */
export const FEE_RATE = 0.005;

/**
 * How much of a dollar budget reaches the trade, WITH the fee inside it:
 * "$500" spends $500 in total — never the amount plus the fee.
 *
 * Solved by bisection because the fee has four bands (and two more for the
 * majors), each needing its own algebra. The total — notional plus fee —
 * rises strictly with the notional on every band and is continuous across
 * their edges, so the largest notional whose total fits the budget is found
 * to well under a cent in sixty halvings, whatever band it lands in.
 */
export function notionalForBudget(usd: number, feeDiscount = 0, mint?: string): number {
  if (!(usd > 0)) return 0;
  const keep = 1 - feeDiscount;
  const total = (n: number) => n + feeFor(n, mint) * keep;
  if (total(0) >= usd) return 0;
  let lo = 0;
  let hi = usd;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (total(mid) <= usd) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Tokens a dollar budget buys, fee inside it. See notionalForBudget(). */
export function qtyForBudget(usd: number, px: number, feeDiscount = 0, mint?: string): number {
  const notional = notionalForBudget(usd, feeDiscount, mint);
  return notional > 0 ? notional / px : 0;
}

/** 10 bps of spread, charged against the trader in both directions. */


/**
 * Price impact: what YOUR order does to the price, as distinct from the
 * spread, which is what the venue charges everyone.
 *
 * A first-order approximation — trade 1% of the resting depth and move the
 * price roughly 1%. The real curve is convex and gets much worse past a few
 * percent of the book, so this UNDERSTATES large orders; it is here because
 * the previous model understated them by charging a flat 10bps whether you
 * bought fifty dollars or five hundred thousand.
 *
 * cipher: replaced by a real quote when aggregator routing lands. A router
 * returns the actual expected output for the actual size across the actual
 * pools, and no local model beats that.
 */
export function impactBps(notionalUsd: number, depthUsd: number | null): number {
  if (!depthUsd || depthUsd <= 0 || notionalUsd <= 0) return 0;
  // Capped: past a third of the book this model stops meaning anything, and
  // an uncapped figure would print slippage of several hundred percent.
  return Math.min(5_000, (notionalUsd / depthUsd) * 10_000);
}

/**
 * The price you actually get, which is never the price on the chart.
 *
 * cipher: a flat spread. The real number comes from route depth — a $50 order
 * and a $500,000 order do not cross the same book — and lands with aggregator
 * quoting in phase 1. A flat 10bps is honest about the direction of the error
 * without inventing a depth model we do not have.
 */
export function fillPrice(mark: number, side: "buy" | "sell", extraBps = 0): number {
  const bps = SPREAD_BPS + Math.max(0, extraBps);
  return side === "buy" ? mark * (1 + bps / 10_000) : mark * (1 - bps / 10_000);
}

/**
 * The price with the commission already inside it.
 *
 * The UI does not itemise fees anywhere, so every price it shows has to be
 * this one: quantity times all-in price is exactly the cash that moved.
 * Quoting the raw fill price beside a balance that also moved by the fee
 * leaves a gap the user can see and cannot explain, which is worse than
 * either showing the fee or hiding it properly.
 *
 * Takes a Quote or a Fill — both carry the four fields it needs.
 */
export function allInPrice(t: {
  side: "buy" | "sell";
  qty: number;
  price: number;
  feeUsd: number;
}): number {
  if (!(t.qty > 0)) return t.price;
  const notional = t.qty * t.price;
  return (t.side === "buy" ? notional + t.feeUsd : notional - t.feeUsd) / t.qty;
}

/**
 * Total account value, marked at live prices.
 *
 * MARKS ARE PER MINT, and a missing one is skipped rather than treated as
 * zero. A price feed that has not answered yet is not a position worth
 * nothing; writing it down as zero would show someone their balance
 * collapsing every time a request was slow, which is the single most alarming
 * thing a trading screen can do.
 */
export function equity(a: Account, marks: Record<string, number>): number {
  let total = a.usdc;
  for (const [mint, p] of Object.entries(a.positions)) {
    const mark = marks[mint];
    if (mark === undefined || !Number.isFinite(mark)) continue;
    total += p.qty * mark;
  }
  return total;
}

/** P&L on one open position. Moves every tick; nothing is booked until a sell. */
export function unrealised(a: Account, mint: string, mark: number): number {
  const p = positionOf(a, mint);
  return p.qty < DUST ? 0 : p.qty * (mark - p.costBasis);
}

/** P&L across every open position, for the marks that are known. */
export function unrealisedTotal(a: Account, marks: Record<string, number>): number {
  let total = 0;
  for (const [mint, p] of Object.entries(a.positions)) {
    const mark = marks[mint];
    if (mark === undefined || !Number.isFinite(mark) || p.qty < DUST) continue;
    total += p.qty * (mark - p.costBasis);
  }
  return total;
}

/**
 * Turn the compiler's Amount into a quantity of SOL.
 *
 * Returns null when the amount cannot mean anything for this side — buying
 * "a third of your position" is not an instruction, it is a misparse, and the
 * caller must refuse rather than pick a number.
 */
export function resolveQty(
  amount: Amount,
  side: "buy" | "sell",
  a: Account,
  mint: string,
  mark: number,
): number | null {
  const px = fillPrice(mark, side);
  switch (amount.kind) {
    case "usd":
      /* A buy's dollars are the whole budget, fee included. */
      return side === "buy" ? qtyForBudget(amount.value, px, a.feeDiscount ?? 0, mint) : amount.value / px;
    case "tokens":
      return amount.value;
    case "percentOfPosition":
      /* A percentage of THIS market's position. Reading the whole account
         would sell a third of the wrong coin the moment a second one is
         held. */
      return side === "sell" ? (positionOf(a, mint).qty * amount.value) / 100 : null;
  }
}

export interface Quote {
  side: "buy" | "sell";
  qty: number;
  price: number;
  /** qty × price, before fee. */
  notionalUsd: number;
  feeUsd: number;
  /** What leaves the USDC balance on a buy, or lands in it on a sell. */
  cashUsd: number;
  /** How far THIS order moves the price, in bps. 0 when depth is unknown. */
  impactBps: number;
  /**
   * Where the fill price came from.
   *
   * "quoted" means a real Jupiter route priced this exact size. "modelled"
   * means the spread-and-impact approximation below, which is fine for SOL and
   * badly wrong for a thin pool. Recorded rather than inferred, because a
   * number a user is charged against should say how it was arrived at.
   */
  pricing: "quoted" | "modelled";
  /** The pools the quote went through. Empty when modelled. */
  route: string;
  /** Null when the order is executable; a sentence for the user when it is not. */
  refusal: string | null;
}

/**
 * Price an order without executing it, including the reason it would fail.
 *
 * One function, so the preview on the ticket and the actual execution can
 * never disagree. Two code paths for "what will this cost" is how a screen
 * ends up promising one number and charging another.
 */
export function quote(
  a: Account,
  mint: string,
  side: "buy" | "sell",
  qty: number,
  mark: number,
  /*
   * Execution conditions, plus what to call the thing in a refusal.
   *
   * `symbol` exists only for the sentences. The refusals used to say "SOL"
   * because there was nothing else to say; telling someone they hold no SOL
   * when they are trying to sell BONK is worse than saying nothing.
   */
  opts?: {
    depthUsd?: number | null;
    slippageBps?: number;
    symbol?: string;
    /**
     * A REAL price for this exact size, from a real route.
     *
     * When present it replaces the model entirely — no spread, no first-order
     * impact guess — because Jupiter has already priced the pools it would
     * cross. It does NOT include cipher's fee (fill.ts asks for none), so
     * feeFor() below is the one and only commission. The model stays for the
     * local paper account, which has no network.
     */
    quoted?: { price: number; impactBps: number; route: string } | null;
  },
): Quote {
  const gross = qty * mark;
  const q = opts?.quoted ?? null;
  const impact = q ? q.impactBps : impactBps(gross, opts?.depthUsd ?? null);
  const price = q ? q.price : fillPrice(mark, side, impact);
  const notionalUsd = qty * price;
  const feeUsd = feeForAccount(a, notionalUsd, mint);
  const cashUsd = side === "buy" ? notionalUsd + feeUsd : notionalUsd - feeUsd;

  let refusal: string | null = null;

  /*
   * Tolerance, checked BEFORE affordability.
   *
   * A trade that would breach slippage does not happen, so telling the user
   * they cannot afford it is answering a question that no longer applies —
   * and it sends them to top up their balance to fix a problem that is about
   * order size against a thin book.
   */
  const tolerance = opts?.slippageBps;
  if (tolerance !== undefined && impact > tolerance) {
    refusal =
      `That size moves the price about ${(impact / 100).toFixed(2)}% and your limit is ` +
      `${(tolerance / 100).toFixed(2)}%. Trade smaller, or raise the tolerance in settings.`;
  } else if (!Number.isFinite(qty) || qty <= 0) {
    refusal = "That is not an amount.";
  } else if (side === "buy" && cashUsd > a.usdc + CASH_EPS) {
    refusal = `That needs $${cashUsd.toFixed(2)} with the fee and you have $${a.usdc.toFixed(2)}.`;
  } else if (side === "sell" && qty > positionOf(a, mint).qty + DUST) {
    const held = positionOf(a, mint).qty;
    const unit = opts?.symbol ?? "of it";
    refusal =
      held < DUST
        ? `You hold no ${opts?.symbol ?? "position"} to sell.`
        : `You hold ${held.toFixed(4)} ${unit} and that sells ${qty.toFixed(4)}.`;
  } else if (side === "sell" && notionalUsd <= feeUsd) {
    /* A sale smaller than its own fee is not a trade, it is a donation. The
       $0.95 floor puts anything under about a dollar here. */
    refusal = `The fee on that is $${feeUsd.toFixed(2)} and the sale is only $${notionalUsd.toFixed(2)}.`;
  }

  return {
    side,
    qty,
    price,
    notionalUsd,
    feeUsd,
    cashUsd,
    impactBps: impact,
    pricing: q ? "quoted" : "modelled",
    route: q?.route ?? "",
    refusal,
  };
}

/**
 * Apply an order. Returns a NEW account — the old one is never mutated, so
 * React sees a changed reference and a failed execute cannot half-corrupt
 * state.
 *
 * Refuses rather than clamps. The scanner clamps oversized sells because a
 * real wallet receives tokens by transfer and the true balance is unknowable;
 * here the balance is known exactly, so quietly filling less than the user
 * asked for would be a lie about what happened.
 */
export function execute(
  a: Account,
  input: {
    /** WHICH COIN. Required — there is no default market any more. */
    mint: string;
    side: "buy" | "sell";
    qty: number;
    mark: number;
    ts: number;
    squawk?: string;
    source?: Fill["source"];
    /** For refusal sentences only. Never an identity. */
    symbol?: string;
    /* Execution conditions, same shape quote() takes. Threaded rather than
       re-derived, so the price the user approved is the price they get. */
    depthUsd?: number | null;
    slippageBps?: number;
    /** A real route's price for this size. See quote(). */
    quoted?: { price: number; impactBps: number; route: string } | null;
  },
): { account: Account; fill: Fill } | { refusal: string } {
  const q = quote(a, input.mint, input.side, input.qty, input.mark, {
    depthUsd: input.depthUsd,
    slippageBps: input.slippageBps,
    symbol: input.symbol,
    quoted: input.quoted,
  });
  if (q.refusal) return { refusal: q.refusal };

  const next: Account = { ...a, fills: [...a.fills], positions: { ...a.positions } };
  next.feesUsd = a.feesUsd + q.feeUsd;

  const held = positionOf(a, input.mint);
  let realisedUsd = 0;

  if (q.side === "buy") {
    /*
     * The fee goes INTO the cost basis rather than sitting beside it.
     *
     * If it did not, a position would open showing exactly $0.00 P&L while
     * the account is already down the commission — the screen would say
     * break-even at a price where selling loses money. Folding it in opens a
     * fresh position slightly red, which is true, and makes the number on the
     * card the price it actually has to reach.
     */
    const cost = q.notionalUsd + q.feeUsd;
    next.positions[input.mint] = {
      qty: held.qty + q.qty,
      costBasis: (held.costBasis * held.qty + cost) / (held.qty + q.qty),
    };
    /* quote() forgives a float's overrun (CASH_EPS); cash never goes below zero. */
    next.usdc = Math.max(0, a.usdc - cost);
  } else {
    /*
     * Average cost, so a partial sale books its share of the basis and the
     * rest of the position keeps the same per-unit cost. FIFO lots change the
     * tax answer but not the P&L, and nobody reading a trading screen is
     * reasoning in lots.
     */
    const proceeds = q.notionalUsd - q.feeUsd;
    realisedUsd = proceeds - q.qty * held.costBasis;
    const left = held.qty - q.qty;
    next.positions[input.mint] = { qty: left, costBasis: held.costBasis };
    next.usdc = a.usdc + proceeds;
    next.realisedUsd = a.realisedUsd + realisedUsd;

    /*
     * Flat resets the basis. Same reason the trailing high-water mark resets
     * in the scanner: carry a stale reference across a round trip and the
     * next position gets measured against a price from the last one.
     *
     * A crumb counts as flat, but its cost is BOOKED rather than forgotten —
     * the user paid for it and can never sell it, so it is a realised loss,
     * not a rounding error to be quietly dropped.
     */
    if (left < DUST || left * q.price < CRUMB_USD) {
      realisedUsd -= left * held.costBasis;
      next.realisedUsd = a.realisedUsd + realisedUsd;
      /*
       * DELETED, not zeroed. A flat position is an absent one — otherwise the
       * account accumulates a zero row for every coin ever touched, and
       * anything iterating positions (equity, the holdings list, the worker's
       * "is this flat" check) walks a list that only ever grows.
       */
      delete next.positions[input.mint];
    }
  }

  const fill: Fill = {
    /*
     * NOT DERIVED FROM fills.length. The worker loads an account WITHOUT its
     * fills to save a query, so that length is always 0 there — and two rungs
     * of a ladder firing in the same second produced the same id twice. The
     * database then dropped the second row while the balance had already
     * moved: money gone with no record of why.
     */
    id: newId("f"),
    ts: input.ts,
    mint: input.mint,
    side: q.side,
    qty: q.qty,
    price: q.price,
    feeUsd: q.feeUsd,
    realisedUsd,
    squawk: input.squawk?.trim() ?? "",
    source: input.source ?? "ticket",
  };
  next.fills.push(fill);

  return { account: next, fill };
}

/**
 * The largest buy the balance supports, solved rather than guessed — the
 * notional whose total with the fee fits the cash (notionalForBudget), for
 * the market being bought, because a major pays a different fee.
 *
 * Rounded DOWN to the cent, which a test insisted on: the exact limit becomes
 * a quantity and then a notional again, and that round trip lands a fraction
 * of a cent over the balance. A Max button that is always refused by floating
 * point is worse than no Max button.
 */
export function maxBuyUsd(a: Account, mint?: string): number {
  const raw = notionalForBudget(a.usdc, a.feeDiscount ?? 0, mint);
  /* Strictly below an exact limit: bisection can land ON it ($0.50 of cash is
     exactly $0.40 + $0.10), and the round trip through a quantity then lands a
     hair over — refused, which is the case the rounding exists to prevent. */
  return Math.max(0, Math.floor(raw * 100 - 1e-6) / 100);
}

/**
 * The largest amount you can TYPE into a buy — the whole budget, fee included.
 *
 * maxBuyUsd() is what reaches the pool; this is what leaves the cash. The box
 * on the ticket takes the second one ("$500" spends $500, fee inside it), so
 * the "available" line beside it has to be the second one too. It showed the
 * first: $10,000 of cash read "$9,950.25 available", and tapping it typed
 * $9,950.25 as a budget — which then took its own fee out again and stranded
 * about fifty dollars the account could have spent.
 *
 * It IS the cash, down to the cent, so it matches the Cash figure in the
 * header. It used to keep a cent back ($9,999.99 beside $10,000.00) because a
 * budget of the exact balance could be refused over a float error; quote()
 * now forgives that error (CASH_EPS). Zero when the cash cannot cover a fee.
 */
export function maxSpendUsd(a: Account, mint?: string): number {
  if (!(maxBuyUsd(a, mint) > 0)) return 0;
  /* The 1e-6 stops a balance like $4.35 (434.99999… cents) losing a cent. */
  return Math.floor(a.usdc * 100 + 1e-6) / 100;
}
