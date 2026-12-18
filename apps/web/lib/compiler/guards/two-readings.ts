import type { Compiled, OrderSpec } from "@cipher/shared";
import { resolveMarket } from "../../market/markets.ts";
import { sameTrade } from "../same-trade.ts";
import { namesOpenCoin } from "./open-coin.ts";
import { plainOrder } from "./every-word.ts";

/**
 * THE MODEL AND THE GRAMMAR BOTH READ A COMPLETE ORDER, AND NOT THE SAME ONE.
 *
 * The model's used to win without a word. The second model was the only check
 * on it, and the day that key expired (18 Dec 2026) there was none: one model,
 * reading alone, on real money. The grammar is a reader nobody can switch off,
 * and it had already read the sentence. When the two differ, the person is
 * shown both and picks.
 */
export function twoReadings(
  model: Compiled | null,
  grammar: Compiled,
  coin: string | undefined,
  reads: (sentence: string, spec: OrderSpec) => boolean,
): Compiled | null {
  if (model?.intent.kind !== "order" || grammar.intent.kind !== "order") return null;
  /* "this" to one reader is "SOL" to the other. */
  const onScreen = (s: OrderSpec): OrderSpec =>
    s.entry && coin && namesOpenCoin(s.entry.token, coin, resolveMarket(coin)?.name) ? { ...s, entry: { ...s.entry, token: coin } } : s;
  const a = onScreen(model.intent.spec);
  const b = onScreen(grammar.intent.spec);
  if (sameTrade(a, b)) return null;
  const options = [a, b].flatMap((s) => {
    const plain = plainOrder(s, coin ?? s.entry?.token ?? "");
    return plain && reads(plain, s) ? [{ label: plain[0].toUpperCase() + plain.slice(1), sentence: plain }] : [];
  });
  if (options.length < 2) {
    return {
      version: grammar.version,
      intent: { kind: "refusal", reason: "notUnderstood", message: "I read that two different ways, so I did nothing. Say it again with the exact size, coin and price, like \"sell 50% of my SOL at $100\"." },
      source: "model",
      warnings: [],
    };
  }
  return {
    version: grammar.version,
    intent: { kind: "clarify", question: "I can read that two ways, so nothing has happened yet. Which one?", options },
    source: "model",
    warnings: [],
  } as Compiled;
}
