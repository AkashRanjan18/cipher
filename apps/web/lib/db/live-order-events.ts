import { db } from "./client.ts";

/**
 * One event in a real resting order's life. Returns true ONLY when this
 * call inserted it: that is the exactly-once gate the sync books behind,
 * so two tabs syncing at once book a fired stop once.
 */
export async function recordOrderEvent(e: {
  jupiterId: string;
  userId: string;
  at: number;
  event: string;
  signature: string;
  inAmount: string | null;
  outAmount: string | null;
  priceUsd: number | null;
  detail: string | null;
}): Promise<boolean> {
  const rows = await db()`
    insert into live_order_events (jupiter_id, user_id, at, event, signature, in_amount, out_amount, price_usd, detail)
    values (${e.jupiterId}, ${e.userId}, ${e.at}, ${e.event}, ${e.signature}, ${e.inAmount}, ${e.outAmount}, ${e.priceUsd}, ${e.detail})
    on conflict (jupiter_id, event, signature) do nothing
    returning id
  `;
  return rows.length > 0;
}
