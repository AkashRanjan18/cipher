import type { Compiled } from "@cipher/shared";

/*
 * "stop loss on my btc at $120,000" with BTC at $100,000.
 *
 * A stop sits BELOW the price. This one is above it, so the person misspoke a
 * number — but the model filled it as a resting sell at 120,000, which is a
 * target: the opposite of what was asked, armed without a word (fresh exam,
 * 15 Dec 2026). validate.ts catches this on an EXIT through `direction`
 * (guards/sides.ts); a stop said as the order itself has no exit to carry it.
 *
 * So: the sentence names a stop, and it names no target, and the order sells
 * at a price at or above the market → refuse, with both numbers.
 */
const STOP = /\b(stop(?:\s*loss)?|stoploss|sl)\b/;
const TARGET = /\b(target|tp\d?|take\s*profits?|limit)\b/;

export function stopAbove(said: string, read: Compiled, price: number | undefined): Compiled | null {
  if (read.intent.kind !== "order" || !price) return null;
  const s = said.toLowerCase();
  if (!STOP.test(s) || TARGET.test(s)) return null;
  const t = read.intent.spec.entry?.trigger;
  /* "sell 60% at 300, stop the rest at -20%": the stop is placed, so the 300
     is the sell's own price and nobody called it a stop. */
  if (read.intent.spec.exits.length > 0) return null;
  if (read.intent.spec.entry?.side !== "sell" || t?.kind !== "priceAbsolute" || t.value < price) return null;
  const fmt = (n: number) => "$" + n.toLocaleString("en-US", { maximumFractionDigits: 8 });
  return {
    version: read.version,
    intent: {
      kind: "refusal",
      reason: "notUnderstood",
      message: `A stop goes below the price, and ${fmt(t.value)} is above it (${fmt(price)}), so I did nothing. Say a lower price, or "sell at ${fmt(t.value)}" if you meant a target.`,
    },
    source: read.source,
    warnings: [],
  };
}
