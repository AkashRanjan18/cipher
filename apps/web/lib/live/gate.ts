/**
 * Who may trade real money, and how much.
 *
 * CLAUDE.md: "Closed beta with a ceiling on total dollars under authority,
 * raised as the engine proves itself." This is that ceiling at its first
 * setting: nobody, until a user id is listed.
 *
 *   LIVE_USERS     comma-separated Privy user ids. Unset means paper for all.
 *   LIVE_MAX_USD   the most one real trade may be worth. Default $25.
 *
 * Read on the SERVER only. A browser that claims to be live is told no by
 * the route, whatever it renders.
 */

import { feeFor } from "../account/paper.ts";

/**
 * cipher's fee on a real swap, as the basis points Jupiter will take for it.
 *
 * The schedule is the paper ledger's own (`feeFor`), so a real trade and a
 * paper one are charged by the same table. It is converted to a rate because
 * that is the only shape Jupiter's referral fee accepts, and CLAMPED because
 * Jupiter only accepts 50 to 255 bps:
 *
 *   under about $4   the $0.10 flat fee would be more than 2.55%, so the
 *                    trade pays 2.55% — less than the schedule says
 *   a major          the 0.05% rate is under the 0.50% floor, so it pays
 *                    0.50% — more than the schedule says
 *
 * `discount` is the 10% off for joining with a code. The same 0.50% floor
 * swallows it on a trade of $190 and up, where the fee is already 0.50%.
 *
 * cipher: both edges go away when real swaps move from /order to /build,
 * which takes any rate. Jupiter keeps a fifth of whatever this collects.
 */
export function referralBps(usd: number, mint: string, discount = 0): number {
  if (!(usd > 0)) return 50;
  const bps = Math.round(((feeFor(usd, mint) * (1 - discount)) / usd) * 10_000);
  return Math.min(255, Math.max(50, bps));
}

/** The Jupiter referral account fees land in. Unset means no fee is taken. */
export function referralAccount(): string | null {
  const a = (process.env.JUP_REFERRAL_ACCOUNT ?? "").trim();
  return a.length >= 32 && a.length <= 44 ? a : null;
}

export function isLive(userId: string): boolean {
  const list = (process.env.LIVE_USERS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return list.includes(userId);
}

export function maxUsd(): number {
  const n = Number(process.env.LIVE_MAX_USD);
  return Number.isFinite(n) && n > 0 ? n : 25;
}

/**
 * A size in human units as base units, without going through a float product
 * that can round a uint64. Truncates: never more than was asked.
 */
export function toBase(amount: number, decimals: number): bigint {
  if (!Number.isFinite(amount) || amount <= 0) return BigInt(0);
  const [whole, frac = ""] = amount.toFixed(decimals + 3).split(".");
  const padded = (frac + "0".repeat(decimals)).slice(0, decimals);
  return BigInt(whole + padded);
}

export function fromBase(amount: string | bigint, decimals: number): number {
  return Number(amount) / 10 ** decimals;
}

export type LiveAmount =
  | { kind: "usd"; value: number }
  | { kind: "tokens"; value: number }
  | { kind: "percentOfPosition"; value: number };

export interface Sized {
  /** Base units of the INPUT: lamports on a buy, the coin on a sell. */
  amount: bigint;
  /** What that is worth, for the cap and the receipt. */
  usd: number;
}

/**
 * Turn what was said into the exact amount to swap, or the sentence that
 * explains why not. Pure, so the arithmetic that sizes a real trade is the
 * part with tests behind it.
 */
export function sizeTrade(input: {
  side: "buy" | "sell";
  amount: LiveAmount;
  /** USD per SOL and per coin, from the server's own price read. */
  solUsd: number;
  coinUsd: number;
  coinDecimals: number;
  /** Lamports and coin base units the wallet holds. */
  lamports: bigint;
  held: bigint;
  label: string;
  capUsd: number;
}): Sized | { refusal: string } {
  const { side, amount, solUsd, coinUsd, coinDecimals, lamports, held, label, capUsd } = input;
  if (!(solUsd > 0) || !(coinUsd > 0)) return { refusal: "No live price right now, so nothing was traded." };
  if (!(amount.value > 0)) return { refusal: "That size is zero, so nothing was traded." };

  if (side === "buy") {
    if (amount.kind === "percentOfPosition") {
      return { refusal: `Say how much to buy in dollars, like "buy $5 of ${label}".` };
    }
    const usd = amount.kind === "usd" ? amount.value : amount.value * coinUsd;
    if (usd > capUsd) return { refusal: `Real money is capped at $${capUsd} a trade for now. Nothing was traded.` };
    const need = toBase(usd / solUsd, 9);
    if (need > lamports) {
      return {
        refusal: `That needs ${(usd / solUsd).toFixed(4)} SOL and your wallet holds ${fromBase(lamports, 9).toFixed(4)}. Nothing was traded.`,
      };
    }
    return { amount: need, usd };
  }

  if (held <= BigInt(0)) return { refusal: `You hold no ${label}, so there is nothing to sell.` };
  let qty: bigint;
  if (amount.kind === "percentOfPosition") {
    if (amount.value > 100) return { refusal: "That is more than you hold. Nothing was traded." };
    /* 100% is the exact balance, never a rounded one that leaves dust. */
    qty = amount.value >= 100 ? held : (held * BigInt(Math.round(amount.value * 100))) / BigInt(10_000);
  } else {
    qty = toBase(amount.kind === "tokens" ? amount.value : amount.value / coinUsd, coinDecimals);
    if (qty > held) {
      return {
        refusal: `You hold ${fromBase(held, coinDecimals)} ${label}, which is less than that. Nothing was traded.`,
      };
    }
  }
  if (qty <= BigInt(0)) return { refusal: "That size is too small to trade." };
  const usd = fromBase(qty, coinDecimals) * coinUsd;
  if (usd > capUsd) return { refusal: `Real money is capped at $${capUsd} a trade for now. Nothing was traded.` };
  return { amount: qty, usd };
}
