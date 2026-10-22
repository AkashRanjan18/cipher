import { db, num } from "../db/client.ts";
import { HANDLE } from "./profiles.ts";

/**
 * The leaderboard, and the attribution it is built from.
 *
 * THE RANKING IS THE PRODUCT. Every other board ranks a trader on their own
 * gains — fomo on public P&L and win rate, Axiom's Trader Scan on a wallet's
 * own realised PnL — because that number is already lying around. It selects
 * for the lucky and for people distributing to their followers, and it can be
 * faked by anyone willing to trade against themselves.
 *
 * This one ranks on what a trader made OTHER people. You cannot fake other
 * people's realised profits without paying them real money.
 *
 * WHY IT WAS BLOCKED, AND WHY IT IS NOT. CLAUDE.md said this number needs
 * copy trading, which is phase 4 — so the list shipped as an empty state
 * explaining itself. That was wrong by one step. Copy trading is one way to
 * observe influence; "use this order" is another, and it already ships. When
 * a stranger lifts your sentence into their own bar and trades it, that is
 * the same event measured through a weaker instrument. The number is the
 * same shape, so phase 4 feeds this rather than replacing it.
 *
 * Server-only. app/api/social/leaders is authorisation around these.
 */

type Row = Record<string, unknown>;

/** How many names the board shows. A ranking nobody can read is a list. */
export const BOARD = 25;

export interface Leader {
  rank: number;
  handle: string;
  displayName: string | null;
  /** Distinct people who took one of their sentences and closed a trade on it. */
  takers: number;
  /** Closed trades born from their sentences. The sample size. */
  closes: number;
  /** Dollars those people booked. NEGATIVE when a leader cost them money. */
  profitUsd: number;
  /** Share of those closes that booked a profit, 0-100. */
  winPct: number;
  /** Profit against what those people put in, signed. */
  returnPct: number;
}

/**
 * Write down that a sentence changed hands.
 *
 * Called when "use this order" fires, which fills the taker's prompt bar and
 * stops — so this records an INTENT, not a trade. Most rows will never
 * produce a fill, and that is the correct ratio to be looking at: it is the
 * only measure of how persuasive a sentence was on its own.
 *
 * Returns the row id, which the taker's next trade on that coin carries.
 */
export async function recordSay(
  authorId: string,
  takerId: string,
  mint: string,
  sentence: string,
  sourceFillId: string | null,
): Promise<number | null> {
  // Lifting your own sentence is not influence. The table refuses it too; a
  // check constraint firing is an exception, and this is an ordinary case.
  if (authorId === takerId) return null;
  const rows = (await db()`
    insert into says (author_id, taker_id, at, mint, sentence, source_fill_id)
    values (${authorId}, ${takerId}, ${Date.now()}::bigint, ${mint}, ${sentence.slice(0, 500)},
            ${sourceFillId})
    returning id
  `) as Row[];
  return rows[0] ? num(rows[0].id) : null;
}

/**
 * The say a taker is holding for a coin and has not spent yet, if any.
 *
 * The bar is filled and then the person edits, thinks, and presses Enter some
 * seconds later — so the trade arrives separately from the handover and has
 * to find its way back to it. The newest unspent say for that taker and that
 * coin is the right one: taking a second sentence for the same coin replaces
 * the first, which is what the person did.
 *
 * ONE HOUR. After that they are trading on their own account of things, not
 * on a sentence they read; attributing it would flatter the author.
 *
 * AND ONCE. A say that has already opened an episode is spent, which the
 * fills carrying it are the record of. Without that clause a single sentence
 * kept re-attaching: the taker went flat, bought the same coin again twenty
 * minutes later on their own judgement, and the author was credited for that
 * round trip too — every round trip, for a whole hour, from one sentence.
 * Caught by the test for exactly this, which is why the rule is here and not
 * in a comment about future work.
 */
export async function liveSay(takerId: string, mint: string): Promise<number | null> {
  const rows = (await db()`
    select id from says
    where taker_id = ${takerId} and mint = ${mint} and at > ${Date.now() - 3_600_000}::bigint
      and not exists (select 1 from fills where fills.say_id = says.id)
    order by at desc, id desc
    limit 1
  `) as Row[];
  return rows[0] ? num(rows[0].id) : null;
}

/**
 * The board.
 *
 * ONLY SELLS COUNT, because only a sell has a number. A buy attributed to a
 * sentence is a position, not a result, and a leaderboard that counted them
 * would rank people on how much trading they caused — which is the volume
 * ranking wearing a profit ranking's clothes, and goes up just as fast when
 * everyone who listened lost money.
 *
 * `cost` is what the taker had in: proceeds, less the fee, less what was
 * booked. Same derivation as toPublicTrade's, for the same reason — the
 * ledger keeps average cost basis, not a per-lot history.
 *
 * cipher: the only sybil guard here is author <> taker. Someone with fifty
 * accounts can take their own sentences and print a score, and real money
 * makes that worth doing. Before the leaderboard pays anybody it needs the
 * per-pair high-water mark the copy-trading design already specifies, plus a
 * floor on distinct takers — both are cheap and neither is honest to add
 * before there is a single row to test them against.
 */
export async function leaders(limit = BOARD): Promise<Leader[]> {
  const rows = (await db()`
    select p.handle,
           p.display_name,
           count(distinct f.user_id)::int                         as takers,
           count(*)::int                                          as closes,
           count(*) filter (where f.realised_usd > 0)::int        as wins,
           coalesce(sum(f.realised_usd), 0)                       as profit,
           coalesce(sum(f.qty * f.price - f.fee_usd - f.realised_usd), 0) as cost
    from fills f
    join says s     on s.id = f.say_id
    join profiles p on p.user_id = s.author_id
    where f.side = 'sell'
      and f.user_id <> s.author_id
    group by p.handle, p.display_name
    order by profit desc, closes desc, p.handle asc
    limit ${limit}
  `) as Row[];

  return rows.map((r, i) => {
    const closes = num(r.closes);
    const profit = num(r.profit);
    const cost = num(r.cost);
    return {
      rank: i + 1,
      handle: String(r.handle),
      displayName: r.display_name == null ? null : String(r.display_name),
      takers: num(r.takers),
      closes,
      profitUsd: profit,
      winPct: closes > 0 ? (num(r.wins) / closes) * 100 : 0,
      /* Against what went in, not against the profit. A leader whose takers
         put in $200 and made $30 is on +15%, however many trades it took. */
      returnPct: cost > 0 ? (profit / cost) * 100 : 0,
    };
  });
}

/** One trader's own line on the board, whether or not they are in the top N. */
export async function standingOf(handle: string): Promise<Leader | null> {
  if (!HANDLE.test(handle)) return null;
  const all = await leaders(1_000);
  return all.find((l) => l.handle === handle) ?? null;
}
