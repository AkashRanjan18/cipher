import { db } from "./client.ts";

export interface LiveOrderRow {
  userId: string;
  at: number;
  wallet: string;
  mint: string;
  kind: string;
  spec: string;
  says: string | null;
  jupiterId: string | null;
  signature: string | null;
  outcome: "placed" | "unknown" | "refused";
  error: string | null;
  said: string | null;
}

/** Append one real resting order to the trail. See migrations/005-live-orders.sql. */
export async function recordLiveOrder(o: LiveOrderRow): Promise<void> {
  await db()`
    insert into live_orders (user_id, at, wallet, mint, kind, spec, says, jupiter_id, signature, outcome, error, said)
    values (
      ${o.userId}, ${o.at}, ${o.wallet}, ${o.mint}, ${o.kind}, ${o.spec}, ${o.says}, ${o.jupiterId},
      ${o.signature}, ${o.outcome}, ${o.error}, ${o.said ? o.said.slice(0, 400) : null}
    )
  `;
}
