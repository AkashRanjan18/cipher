import type { Compiled } from "@cipher/shared";

/*
 * A QUESTION THE SENTENCE ALREADY ANSWERED. The model sometimes asks what the
 * words settle, and the grammar's complete reading of the same sentence is
 * then the answer. Two only, each checked against the words themselves:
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

export function settledQuestion(said: string, grammar: Compiled, model: Compiled): boolean {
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
  return false;
}
