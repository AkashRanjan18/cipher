import type { Compiled } from "@cipher/shared";

/*
 * "buy $100 sol sl 10" on a coin at $140.
 *
 * Read as a price, a $10 stop is 93% under the market and validate refuses
 * it, so the only reading that can be placed is "stop at -10%" — which is
 * how traders write a stop. It is taken that way only when nothing says
 * otherwise: no "$" and no "%" on the number, the number under 100, and the
 * price reading at least half-way down from the live price (it would be
 * refused anyway). "sl 120" on SOL at 140 stays a price.
 */
const BARE = (n: number) =>
  new RegExp(`\\b(?:sl|stop(?:\\s*loss)?)\\s+(?:at\\s+|of\\s+)?${String(n).replace(".", "\\.")}(?![\\d.%$x]|\\s*(?:%|percent|dollars?|bucks|usd)\\b)`, "i");

export function bareStop(text: string, read: Compiled, price: number | undefined): Compiled {
  if (read.intent.kind !== "order" || !price) return read;
  const said = text.toLowerCase();
  let changed = false;
  const exits = read.intent.spec.exits.map((x) => {
    const t = x.trigger;
    /* Under 1 it is a price, never a percent: "stop at 0.0002" on a coin at
       0.0004 was read as a 0.0002% stop, which sells on the first tick.
       Found by the fresh 1,000-sentence exam, 15 Dec 2026. */
    if (t.kind !== "priceAbsolute" || t.value >= 100 || t.value < 1 || t.value > price / 2) return x;
    if (!BARE(t.value).test(said) || new RegExp(`\\$\\s*${String(t.value).replace(".", "\\.")}(?![\\d.])`).test(said)) return x;
    changed = true;
    return { ...x, trigger: { kind: "drawdownFromEntry" as const, percent: t.value } };
  });
  if (!changed) return read;
  return { ...read, intent: { ...read.intent, spec: { ...read.intent.spec, exits } } };
}
