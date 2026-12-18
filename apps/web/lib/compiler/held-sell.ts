import { newId, type OrderSpec } from "@cipher/shared";
import { resolveMarket } from "../market/markets.ts";
import { namesOpenCoin } from "./guards/open-coin.ts";

/**
 * A SELL OF COINS ALREADY HELD THAT WAITS FOR A LEVEL IS AN EXIT.
 *
 * Two cases, both found 19 Dec 2026:
 *
 *   "sell half of my sol at 2x"                  2x of what was paid can only
 *                                                be measured by an exit
 *   "sell half at $120, stop the rest at -20%"   read as a resting sell whose
 *       stop WAITS FOR IT to fill. Until SOL reached $120 there was no stop
 *       at all, and real money refused the sentence. Both belong to the coins
 *       held now, side by side.
 *
 * Only for the coin on screen: another coin keeps its name, and sana.tsx
 * refuses it by name. A plain "sell half at $120" stays a resting sell.
 */
export function heldSell(spec: OrderSpec, coin: string | undefined): OrderSpec {
  const e = spec.entry;
  if (!e || e.side !== "sell" || !e.trigger) return spec;
  if (e.trigger.kind !== "priceMultiple" && spec.exits.length === 0) return spec;
  if (coin && !namesOpenCoin(e.token, coin, resolveMarket(coin)?.name)) return spec;
  return { ...spec, entry: null, exits: [{ id: newId("r"), trigger: e.trigger, amount: e.amount }, ...spec.exits] };
}
