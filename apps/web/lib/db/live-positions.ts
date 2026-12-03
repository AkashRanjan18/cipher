import { db } from "./client.ts";
import { applyFill, EMPTY, type LivePosition } from "../live/ledger.ts";

/**
 * Real-money positions and execution reports (migration 006). The wallet
 * says how much is held; these say what it cost and how each trade went.
 */

export async function livePositions(userId: string): Promise<Map<string, LivePosition>> {
  const rows = await db()`select mint, qty, cost_usd, realised_usd from live_positions where user_id = ${userId}`;
  const out = new Map<string, LivePosition>();
  for (const r of rows) {
    out.set(String(r.mint), { qty: BigInt(String(r.qty)), costUsd: Number(r.cost_usd), realisedUsd: Number(r.realised_usd) });
  }
  return out;
}

/** Fold one landed swap into the position. Read, apply, write: one user's
    trades come from one tab, one at a time. */
export async function bookLiveFill(f: {
  userId: string;
  wallet: string;
  mint: string;
  decimals: number;
  side: "buy" | "sell";
  qty: bigint;
  usd: number;
  feeUsd: number;
  at: number;
}): Promise<LivePosition> {
  const now = (await livePositions(f.userId)).get(f.mint) ?? EMPTY;
  const next = applyFill(now, { side: f.side, qty: f.qty, usd: f.usd });
  await db()`
    insert into live_positions (user_id, wallet, mint, qty, decimals, cost_usd, realised_usd, fees_usd, opened_at, updated_at)
    values (${f.userId}, ${f.wallet}, ${f.mint}, ${next.qty.toString()}, ${f.decimals}, ${next.costUsd}, ${next.realisedUsd}, ${f.feeUsd}, ${f.at}, ${f.at})
    on conflict (user_id, mint) do update set
      wallet = excluded.wallet, qty = excluded.qty, decimals = excluded.decimals,
      cost_usd = excluded.cost_usd, realised_usd = excluded.realised_usd,
      fees_usd = live_positions.fees_usd + ${f.feeUsd}, updated_at = excluded.updated_at
  `;
  return next;
}

export interface ExecutionReport {
  liveFillId: number;
  userId: string;
  at: number;
  mint: string;
  side: "buy" | "sell";
  usd: number | null;
  quotedOut: string | null;
  actualOut: string | null;
  quotedPriceUsd: number | null;
  fillPriceUsd: number | null;
  slippageBps: number | null;
  cipherFeeUsd: number | null;
  jupiterFeeUsd: number | null;
  latencyMs: number | null;
}

export async function recordExecutionReport(r: ExecutionReport): Promise<void> {
  await db()`
    insert into execution_reports (live_fill_id, user_id, at, mint, side, usd, quoted_out, actual_out,
      quoted_price_usd, fill_price_usd, slippage_bps, cipher_fee_usd, jupiter_fee_usd, latency_ms)
    values (${r.liveFillId}, ${r.userId}, ${r.at}, ${r.mint}, ${r.side}, ${r.usd}, ${r.quotedOut}, ${r.actualOut},
      ${r.quotedPriceUsd}, ${r.fillPriceUsd}, ${r.slippageBps}, ${r.cipherFeeUsd}, ${r.jupiterFeeUsd}, ${r.latencyMs})
    on conflict (live_fill_id) do nothing
  `;
}
