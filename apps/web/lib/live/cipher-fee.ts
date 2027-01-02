/**
 * cipher's fee on a real swap, in lamports, from the schedule itself.
 *
 * With /build (lib/live/build.ts) the fee is a plain SOL transfer, so any
 * amount is possible and the schedule applies exactly: $1 up to $100, then
 * 1%, less the invitee discount. No clamp, no share to anyone.
 *
 *   buy   the fee comes OUT of the amount: "$10" is $9 into the swap and
 *         $1 to cipher, $10 in total (notionalForBudget).
 *   sell  the fee is paid from the SOL the sale brings in, and is never more
 *         than half the least SOL the sale can bring. Without that a $1 fee
 *         on a $0.60 leftover would cost the person money to sell, and
 *         getting out must always be possible.
 */

import { feeFor, notionalForBudget } from "../account/paper.ts";

const LAMPORTS = 1_000_000_000;

export function buyFee(a: { totalLamports: bigint; solUsd: number; discount: number }): { feeLamports: bigint; swapLamports: bigint; feeUsd: number } | null {
  if (!(a.solUsd > 0) || a.totalLamports <= BigInt(0)) return null;
  const usd = (Number(a.totalLamports) / LAMPORTS) * a.solUsd;
  const notional = notionalForBudget(usd, a.discount);
  if (!(notional > 0)) return null;
  const feeUsd = feeFor(notional) * (1 - a.discount);
  const feeLamports = BigInt(Math.ceil((feeUsd / a.solUsd) * LAMPORTS));
  const swapLamports = a.totalLamports - feeLamports;
  if (swapLamports <= BigInt(0)) return null;
  return { feeLamports, swapLamports, feeUsd };
}

export function sellFee(a: { usd: number; solUsd: number; discount: number; minOutLamports: bigint }): { feeLamports: bigint; feeUsd: number } {
  if (!(a.solUsd > 0) || !(a.usd > 0) || a.minOutLamports <= BigInt(0)) return { feeLamports: BigInt(0), feeUsd: 0 };
  const scheduled = BigInt(Math.ceil(((feeFor(a.usd) * (1 - a.discount)) / a.solUsd) * LAMPORTS));
  const cap = a.minOutLamports / BigInt(2);
  const feeLamports = scheduled < cap ? scheduled : cap;
  return { feeLamports, feeUsd: (Number(feeLamports) / LAMPORTS) * a.solUsd };
}
