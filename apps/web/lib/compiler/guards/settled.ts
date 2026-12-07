import type { Compiled, Trigger } from "@cipher/shared";

/*
 * A QUESTION THE SENTENCE ALREADY ANSWERED. The model sometimes asks what the
 * words settle, and the grammar's complete reading of the same sentence is
 * then the answer. Only these, each checked against the words themselves
 * (the last two are further down, beside their code):
 *
 *   "dollars or coins?" when the size is written "$2500" (after the spelling
 *   and slang fixes: "2.5k of", "50 dolasr", "one hundred$").
 *
 *   "whole position or split?" for a stop and a target with no size on
 *   either: an exit with no size sells everything (the rule in prompt.ts),
 *   and a stop and a target on the same coins are one OCO — whichever fires
 *   first sells it all and cancels the other.
 */
const NO_EXIT_SIZE = /\d\s*%|\bpercent\b|\bhalf\b|\bthird\b|\bquarter\b|\bthe\s+rest\b|\bremaining\b/;

const TAKE_NOW = /^(?:(?:pls|please)\s+)?(?:sell|(?:take|book|lock\s+in|secure)\s+(?:some\s+)?profits?\s+(?:on|off|with))\s+(?:half|a\s+third|a\s+quarter|\d{1,3}\s*%)(?:\s+of\s+(?:it|my\s+\w+|the\s+position|my\s+position))?(?:\s+now)?\s*[.!]?$/i;

/* A stop: a fall from the entry, or a fixed price below the market now. */
function isStopBelow(t: Trigger, price: number | undefined): boolean {
  if (t.kind === "drawdownFromEntry") return true;
  return t.kind === "priceAbsolute" && price !== undefined && price > 0 && t.value < price;
}

export function settledQuestion(said: string, grammar: Compiled, model: Compiled, price?: number): boolean {
  if (model.intent.kind !== "clarify" || grammar.intent.kind !== "order") return false;
  const q = (model.intent.question ?? "").toLowerCase();
  const spec = grammar.intent.spec;

  const usd = spec.entry?.amount.kind === "usd" ? spec.entry.amount.value : null;
  if (usd !== null && /\b(dollars?|usd|worth|\$)/.test(q) && /\b(tokens?|coins?|sol|units?)\b/.test(q)) {
    const written = [...said.matchAll(/\$(\d+(?:,\d{3})*(?:\.\d+)?)(?![\d.])/g)].map((m) => Number(m[1].replace(/,/g, "")));
    if (written.includes(usd)) return true;
  }

  /* "how should they be sized?", "what amount of SOL?" — for exits, or a
     sell of "my sol", with no size anywhere in the words: all of it. */
  if (/\b(whole|entire|full|split|both|sized?|allocat\w*|how much|what amount|how many)\b/.test(q) && !NO_EXIT_SIZE.test(said)) {
    const all = (a: { kind: string; value: number }) => a.kind === "percentOfPosition" && a.value === 100;
    if (spec.exits.length > 1 && spec.exits.every((x) => all(x.amount))) return true;
    const sellsAll = spec.entry?.side === "sell" && all(spec.entry.amount) && /\b(my|all|everything)\b/.test(said);
    if (sellsAll && spec.exits.length === 0) return true;
  }

  /* "take profit on half" — "what price should the take profit use?" The
     words name no price, time or condition: taking profit with nothing else
     said is selling that part now. Only the whole sentence, and only when
     the grammar read the same thing: a market sell of a share, nothing more. */
  /* "stop loss at $120 — is that a stop or a take profit?" The words named
     it: a stop word, no target word, and the grammar's every exit is a stop
     priced below the market (validate.ts refuses one that is not). */
  if (/\bstop\b/.test(q) && /\b(take[\s-]?profit|target|profit)\b/.test(q)
      && /\b(stop(?:\s*loss)?|sl)\b/i.test(said) && !/\b(take\s*profit|tp|target|profit|sell\s+(?:at|when))\b/i.test(said)
      && spec.exits.length > 0 && spec.exits.every((x) => isStopBelow(x.trigger, price))) return true;

  if (TAKE_NOW.test(said.trim()) && spec.entry?.side === "sell" && spec.entry.trigger === null
      && spec.entry.amount.kind === "percentOfPosition" && spec.exits.length === 0) return true;
  return false;
}
