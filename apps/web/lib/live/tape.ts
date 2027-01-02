import type { Trade } from "../chain/trades.ts";

/**
 * The Trades column, live (2 Jan 2027).
 *
 * The tape comes from GeckoTerminal every ten seconds, and GeckoTerminal is
 * itself some seconds behind the chain, so a trade the chart had already
 * drawn took up to half a minute to appear in the list beside it. The relay
 * sees the same trade within a block: its side and its size, but not the
 * wallet or the transaction, which an account update does not carry.
 *
 * So a trade from the relay goes to the top of the list AT ONCE, as a row
 * with no wallet yet, and the moment GeckoTerminal lists a trade that is
 * the same one it takes its place, wallet, link and all:
 *
 *   same side, GeckoTerminal's time no earlier than RECENT_MS before ours,
 *   and a size within SIZE_TOLERANCE of ours.
 *
 * A live row GeckoTerminal never matches is dropped after KEEP_MS: it is
 * the one without a transaction to check it against, so it does not get to
 * stay on screen indefinitely on our word alone.
 *
 * cipher: the relay reads trades per slot, so two trades in one block arrive
 * as one row of their combined size until GeckoTerminal splits them. The
 * upgrade is a per-transaction feed (gRPC), which carries the wallet too.
 */

export interface LiveTrade {
  ts: number;
  side: "buy" | "sell";
  usd: number;
  /** Set only on the relay's rows: the key for React and for matching. */
  live?: string;
}

export const RECENT_MS = 5_000;
export const KEEP_MS = 60_000;
export const SIZE_TOLERANCE = 0.2;
const MAX_LIVE = 30;
let seq = 0;

const same = (live: LiveTrade, t: Trade) =>
  live.side === t.side &&
  t.ts >= live.ts - RECENT_MS &&
  Math.abs(t.usd - live.usd) <= Math.max(live.usd, t.usd) * SIZE_TOLERANCE;

/**
 * The relay's trades not yet on GeckoTerminal's tape, plus the tape, newest
 * first. Each tape trade confirms at most one live row.
 */
export function mergeTape(tape: Trade[], live: LiveTrade[], now: number): (Trade | LiveTrade)[] {
  const used = new Set<Trade>();
  const pending: LiveTrade[] = [];
  for (const l of live) {
    if (now - l.ts > KEEP_MS) continue;
    const hit = tape.find((t) => !used.has(t) && same(l, t));
    if (hit) used.add(hit);
    else pending.push(l);
  }
  return [...pending, ...tape].sort((a, b) => b.ts - a.ts);
}

/** A relay line's trades as rows. `b`/`s` are counts, `bv`/`sv` SOL; a slot with both sides gives two rows. */
export function liveRows(
  line: { m: string; usd: number; sol: number; slot?: number; b?: number; s?: number; bv?: number; sv?: number },
  now: number,
): LiveTrade[] {
  const solUsd = line.sol > 0 ? line.usd / line.sol : 0;
  if (!(solUsd > 0)) return [];
  const out: LiveTrade[] = [];
  /* The relay can send one slot more than once (a pool and its vaults move in
     the same block), so the slot alone is not a unique row: a running number
     is. Two rows sharing a React key leave stale rows on screen. */
  const key = `${line.m}:${line.slot ?? now}:${++seq}`;
  if (line.b && line.bv && line.bv > 0) out.push({ ts: now, side: "buy", usd: line.bv * solUsd, live: `${key}:b` });
  if (line.s && line.sv && line.sv > 0) out.push({ ts: now, side: "sell", usd: line.sv * solUsd, live: `${key}:s` });
  return out;
}

/** Newest first, bounded, old ones dropped. */
export function keepLive(rows: LiveTrade[], add: LiveTrade[], now: number): LiveTrade[] {
  return [...add, ...rows].filter((r) => now - r.ts <= KEEP_MS).slice(0, MAX_LIVE);
}
