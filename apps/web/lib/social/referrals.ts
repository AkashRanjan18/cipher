/**
 * REFERRALS, ONE LEVEL (the user's call, 29 Dec 2026).
 *
 *   people who joined with your code      30% of the fee they pay
 *
 * and whoever joins with a code pays 10% less. Nothing from the people THEY
 * bring. This replaced Axiom's 30% / 3% / 2% over three levels (19 Dec).
 * The query below still walks a tree; LEVEL_SHARES' length is its depth.
 *
 * THE BASE IS THE FEE ACTUALLY PAID, after the 10% off: Axiom's "net fee". On
 * a real swap Jupiter keeps a fifth of that fee, so of every dollar a friend
 * pays, 80c reaches cipher and 30c is owed on, leaving 50c. A
 * trade cipher earned nothing on (Jupiter took its own fee) owes nobody.
 *
 * Earnings are SUMMED from the trades every time, never stored, so there is no
 * second set of numbers to drift. Paper and real are kept apart: one is owed.
 *
 * cipher: nothing pays this out yet. The amount owed is shown; sending it is a
 * transfer from cipher's fee wallet, and the fee rate on a report came through
 * the browser (lib/live/book.ts), so check it against the chain before paying.
 */

import { db } from "../db/client.ts";
import { LEVEL_SHARES, REFERRAL_DISCOUNT } from "../account/paper.ts";

export interface ReferralLevel {
  people: number;
  /** Fees those people paid, and this person's share of them. */
  paperFeesUsd: number;
  paperEarnedUsd: number;
  realFeesUsd: number;
  realEarnedUsd: number;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * The three levels under one person, always three rows long.
 *
 * `path` is why nobody earns from themselves: A and B can each hold the
 * other's code, and without it A's own trades would come back as level 2.
 */
export async function referralLevels(userId: string): Promise<ReferralLevel[]> {
  const rows = (await db()`
    with recursive tree as (
      select p.user_id, 1 as level, array[${userId}::text, p.user_id] as path
      from profiles p
      where p.referred_by = ${userId} and p.user_id <> ${userId}
      union all
      select p.user_id, t.level + 1, t.path || p.user_id
      from tree t
      join profiles p on p.referred_by = t.user_id
      where t.level < ${LEVEL_SHARES.length}::int and not p.user_id = any(t.path)
    )
    select t.level,
           count(*)::int as people,
           coalesce(sum((select sum(f.fee_usd) from fills f where f.user_id = t.user_id)), 0) as paper,
           coalesce(sum((select sum(e.cipher_fee_usd + coalesce(e.jupiter_fee_usd, 0))
                         from execution_reports e
                         where e.user_id = t.user_id and e.cipher_fee_usd > 0)), 0) as real
    from tree t
    group by t.level
  `) as Record<string, unknown>[];
  return LEVEL_SHARES.map((share, i) => {
    const r = rows.find((x) => num(x.level) === i + 1);
    const paper = num(r?.paper);
    const real = num(r?.real);
    return {
      people: num(r?.people),
      paperFeesUsd: paper,
      paperEarnedUsd: paper * share,
      realFeesUsd: real,
      realEarnedUsd: real * share,
    };
  });
}

/**
 * True when `owner` was brought in by `userId`, however far up. This guards
 * against circles, not shares, so it walks further than LEVEL_SHARES: with
 * one level paid, A under C under B under A would still be a loop.
 */
const CIRCLE_DEPTH = 10;
export async function broughtInBy(owner: string, userId: string): Promise<boolean> {
  let at: string | null = owner;
  for (let i = 0; i < CIRCLE_DEPTH && at; i++) {
    const [r] = (await db()`select referred_by from profiles where user_id = ${at}`) as Record<string, unknown>[];
    at = typeof r?.referred_by === "string" ? r.referred_by : null;
    if (at === userId) return true;
  }
  return false;
}

/**
 * The discount on a REAL trade. A failed read charges the normal fee rather
 * than stopping the trade: the discount is a courtesy, getting out is not.
 */
export async function liveDiscount(userId: string): Promise<number> {
  try {
    const [r] = (await db()`select referred_by from profiles where user_id = ${userId}`) as Record<string, unknown>[];
    return r?.referred_by ? REFERRAL_DISCOUNT : 0;
  } catch {
    return 0;
  }
}
