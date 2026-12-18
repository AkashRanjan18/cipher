import { plainCharacters } from "../voice/characters.ts";

/**
 * THE ANSWER TO SANA'S OWN QUESTION, put back into the sentence it was about.
 *
 * Out of sana.tsx (19 Dec 2026) so it has tests. What comes back is a whole
 * sentence and nothing else: it goes through the model, the second reader and
 * every guard exactly as if it had been typed. It used to skip all of them.
 */

export type Expects = "price" | "percent" | "size";

/** Words that mean a share of the position, accepted as a typed answer. */
const SIZE_WORDS = /^(all|all of it|everything|the rest|rest|half|a half|third|a third|quarter|a quarter)$/;

function tidy(text: string): string {
  const t = plainCharacters(text).trim().toLowerCase().replace(/[.!]$/, "").replace(/\s*percent$/, "%");
  /* "500 dollars" and "500$" are "$500". */
  const money = t.match(/^([\d.,]+\s*[km]?)\s*(?:dollars?|bucks|usd|\$)$/);
  return money ? `$${money[1].trim()}` : t;
}

/**
 * Does this reply answer the question, or start a new one?
 *
 * Narrow on purpose. The cost of a false positive is a sentence folded into a
 * trade it was not part of, so a reply only counts when it looks like nothing
 * BUT a value: a bare number, optionally signed, optionally with a currency or
 * percent marker, or one of the words above. Everything else — including
 * "actually make it 500" — goes back through the router as a fresh sentence.
 */
export function isAnswer(text: string, expects: Expects): boolean {
  const t = tidy(text);
  if (t.length > 24) return false;
  if (expects === "size" && SIZE_WORDS.test(t)) return true;
  /* A size below nothing is not a size; a stop of "-20%" is a stop. */
  if (expects !== "percent" && t.startsWith("-")) return false;
  return /^[-+]?\s*\$?\s*(?:\d[\d,]*(?:\.\d+)?|\.\d+)\s*[km%]?$/.test(t);
}

/** The template with the answer in it, as a sentence the grammar accepts. */
export function answered(template: string, text: string, expects: Expects): string {
  /* ".5" is "0.5", and "+20%" is "20%". */
  const t = tidy(text).replace(/^\+\s*/, "").replace(/(^|[-$])\./, (_, before: string) => `${before}0.`);
  let value: string;
  if (expects === "size" && SIZE_WORDS.test(t)) value = t === "rest" ? "the rest" : t;
  /* "$90" answers "where should the stop sit?" with a price; it used to
     become "$90%". A bare number is a percentage: that is what was asked. */
  else if (/[%$]/.test(t)) value = t;
  else if (expects === "percent") value = `${t}%`;
  /* A price, or a size that is a bare number: dollars. */
  else value = `$${t}`;
  /* A function, because "$1" in a plain replacement string means a group. */
  return template.replace("{}", () => value);
}
