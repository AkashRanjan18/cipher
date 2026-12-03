import { db } from "./client.ts";

export interface LiveFill {
  userId: string;
  at: number;
  wallet: string;
  mint: string;
  side: "buy" | "sell";
  inAmount: string | null;
  outAmount: string | null;
  usd: number | null;
  signature: string | null;
  ok: boolean;
  error: string | null;
  said: string | null;
}

/** Append one real swap to the trail. See migrations/004-live-fills.sql. */
export async function recordLiveFill(f: LiveFill): Promise<number | null> {
  const rows = await db()`
    insert into live_fills (user_id, at, wallet, mint, side, in_amount, out_amount, usd, signature, ok, error, said)
    values (
      ${f.userId}, ${f.at}, ${f.wallet}, ${f.mint}, ${f.side}, ${f.inAmount}, ${f.outAmount},
      ${f.usd}, ${f.signature}, ${f.ok}, ${f.error}, ${f.said ? f.said.slice(0, 400) : null}
    )
    returning id
  `;
  return rows[0] ? Number(rows[0].id) : null;
}
