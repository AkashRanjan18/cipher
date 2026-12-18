import type { OrderSpec } from "@cipher/shared";
import { normaliseSpeech } from "../../voice/normalise.ts";

/**
 * A STOP IS BELOW THE PRICE AND A TARGET IS ABOVE IT — SAID, NOT GUESSED.
 *
 * An exit at a price carried no record of what the person CALLED it, so its
 * side was inferred from where the number sits. "stop at 150" with SOL at 140
 * became a sell when SOL rises to 150: a take-profit, the opposite of a stop,
 * placed without a word (street exam, 4 Dec 2026). The person almost
 * certainly misspoke a number — and a stop that cannot stop is the worst
 * possible thing to arm quietly.
 *
 * So the word beside the number fixes `direction` on the exit: stop / stop
 * loss / sl / cut → below, target / tp / take profit → above. validate.ts
 * then refuses one on the wrong side of the market, with the reason, and
 * Jupiter's planner (lib/live/trigger/plan.ts) already honours the field.
 *
 * Only fills a direction nobody set, and only when ONE kind of word sits
 * right before that number. "sell at 150" names no side and keeps the old
 * inference; both words before one number is unclear and is left alone.
 *
 * Mutates the spec in place and returns it, because the caller is about to
 * hand this exact object to validate and to the planner.
 */
const STOP = /\b(stop(?:\s*loss)?|stoploss|sl|cut(?:\s+(?:it|me|my\s+loss(?:es)?))?)\b/;
const TARGET = /\b(target(?:\s+price)?|tp\d?|take\s*profits?|profit)\b/;

export function nameSides(said: string, spec: OrderSpec): OrderSpec {
  /* "$150,000" is the number 150000: without this a stop said with a comma
     found no word beside it and armed as a target (fresh exam 2, 16 Dec 2026). */
  /* Normalised as the readers saw it: "85k" is 85000 and "eighty" is 80. Read
     raw, "take profit at 85k" under the market found no word beside its
     number and armed as a stop (19 Dec 2026). */
  const s = normaliseSpeech(said).toLowerCase().replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
  for (const x of spec.exits) {
    const t = x.trigger;
    if (t.kind !== "priceAbsolute" || t.direction) continue;
    const words = String(t.value).replace(".", "\\.");
    /* The 30 characters before each place the number is said. */
    for (const m of s.matchAll(new RegExp(`(?<![\\d.])\\$?${words}(?!\\d|\\.\\d|\\s*(?:%|x\\b))`, "g"))) {
      const before = s.slice(Math.max(0, (m.index ?? 0) - 30), m.index);
      /* Only the clause the number is in: stop at the last comma, "and" or "sell". */
      const clause = before.split(/,|;|%|\.\s|\band\b|\bthen\b|\bsell\b|\bdump\b/).pop() ?? before;
      const stop = STOP.test(clause);
      const target = TARGET.test(clause);
      if (stop !== target) {
        t.direction = stop ? "below" : "above";
        break;
      }
    }
  }
  return spec;
}
