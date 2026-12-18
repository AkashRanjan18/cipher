import type { OrderSpec } from "@cipher/shared";
import { askModels, type Outcome, type Provider } from "./llm.ts";
import { canonical, sameTrade } from "./same-trade.ts";
import type { ModelCompiled } from "./schema.ts";

/**
 * TWO READERS MUST AGREE BEFORE AN ORDER GOES THROUGH.
 *
 * The street exam (scripts/street/, 4 Dec 2026) ran 808 sentences through the
 * model and every wrong trade that survived the guards was the model reading
 * an unclear sentence ONE way, confidently: "sell my sol at 100 as a stop and
 * 50% of it" — all of it, or half? It picked half. No rule written in advance
 * catches the sentence nobody thought to write a rule for.
 *
 * A second model from a DIFFERENT family reads the same sentence at the same
 * time. Two unrelated models making the same mistake on the same sentence is
 * far rarer than one making it. When they disagree on what to trade, cipher
 * does nothing and says it read the sentence two ways — the same answer a
 * careful person gives when they are not sure what you meant.
 *
 * WHAT COUNTS AS AGREEING is the trade, not the wording: the same side, coin,
 * size, trigger and exits. Ids, slippage defaults and the order of the exits
 * do not matter. Two spellings of one trade ("sell half at 180" as a resting
 * sell, or as an exit on coins held) are the same trade.
 *
 * WHEN THE SECOND READER CANNOT ANSWER (no key, timeout, bad JSON) the first
 * reader's order stands, still behind every guard in choose.ts and
 * validate.ts. An outage of the checker must not become an outage of the
 * prompt bar; it makes cipher exactly as safe as it was before this file.
 *
 *   SECOND_MODEL   default deepseek/deepseek-v4-flash, through OPENROUTER_API_KEY.
 *                  Set it to "off" to read once.
 */

export { canonical, sameTrade };
type Spec = Pick<OrderSpec, "entry" | "exits">;

export function secondReader(env: Record<string, string | undefined> = process.env): Provider | null {
  const model = env.SECOND_MODEL || "deepseek/deepseek-v4-flash";
  if (!env.OPENROUTER_API_KEY || model === "off") return null;
  return {
    name: "second",
    url: "https://openrouter.ai/api/v1/chat/completions",
    key: env.OPENROUTER_API_KEY,
    model,
    /* No thinking: the second reader checks, it does not need to deliberate,
       and every second it spends is a second the trader waits. */
    extra: { reasoning: { enabled: false } },
  };
}

/* ───────────────────────────── reading twice ────────────────────────────── */

const TWO_WAYS =
  "I read that two different ways, so I did nothing. Say it again with the exact size, coin and price — like \"sell 50% of my SOL at $100\".";

/**
 * The first reader's answer, checked by the second.
 *
 * Both are asked at once, so the check costs no extra waiting unless the
 * second reader is the slower one, and it is given less time than the first.
 * Only an ORDER is checked: a question, a screen or a refusal moves no money.
 */
export async function readTwice(
  system: string,
  user: string,
  heldQty?: number,
  opts: { primary?: Provider[]; second?: Provider | null; fetchImpl?: typeof fetch } = {},
): Promise<Outcome & { checked?: "agreed" | "disagreed" | "unchecked" }> {
  const second = opts.second === undefined ? secondReader() : opts.second;
  const [first, check] = await Promise.all([
    askModels(system, user, { list: opts.primary, fetchImpl: opts.fetchImpl }),
    second
      ? askModels(system, user, { list: [second], fetchImpl: opts.fetchImpl, timeoutMs: 7_000 })
      : Promise.resolve(null),
  ]);
  if (!first.ok) {
    /* The first reader is down: the second reader's order is NOT used alone.
       An unchecked order from the checker is no better than an unchecked one
       from the reader, and the grammar is the fallback for exactly this. */
    return first;
  }
  if (first.compiled.intent.kind !== "order") return { ...first, checked: "unchecked" };
  if (!check || !check.ok) return { ...first, checked: "unchecked" };

  const a = first.compiled.intent.spec;
  const b = check.compiled.intent;
  if (b.kind === "order" && sameTrade(a as Spec, b.spec as Spec, heldQty)) {
    /* Agreed. The canonical spelling goes forward, so "all of it" written as
       a coin count becomes 100% and survives a change in the holding. */
    const c = canonical(a as Spec, heldQty);
    const compiled: ModelCompiled = {
      ...first.compiled,
      intent: { ...first.compiled.intent, spec: { ...a, entry: c.entry, exits: c.exits } as typeof a },
    };
    return { ...first, compiled, checked: "agreed" };
  }
  /* The second reader found a real question to ask ("$100 or 100 coins?").
     Its question is more useful than a generic "I read it two ways". */
  if (b.kind === "clarify") return { ...check, checked: "disagreed" };
  /*
   * Disagreed — or the second reader refused to trade at all. Either way one careful reader was not sure this is an order,
   * and not trading is the only answer that cannot cost money.
   */
  const compiled = {
    ...first.compiled,
    intent: { kind: "refusal", reason: "notUnderstood", message: TWO_WAYS },
  } as ModelCompiled;
  return { ...first, compiled, checked: "disagreed" };
}
