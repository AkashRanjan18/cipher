import { test } from "node:test";
import assert from "node:assert/strict";
import type { OrderSpec } from "@cipher/shared";
import { canonical, readTwice, sameTrade } from "../second-reader.ts";
import { guardSentence } from "../guards/sentence.ts";
import { unplacedNumbers } from "../unconsumed.ts";
import { fixSpelling } from "../../voice/spelling.ts";
import { normaliseSpeech } from "../../voice/normalise.ts";
import type { Provider } from "../llm.ts";

/*
 * Everything the street exam (scripts/street/, 4 Dec 2026) found, pinned so
 * it cannot come back without a failing test.
 */

const entry = (over: Partial<NonNullable<OrderSpec["entry"]>> = {}): NonNullable<OrderSpec["entry"]> => ({
  side: "buy", token: "sol", mint: null, amount: { kind: "usd", value: 100 }, slippageBps: 300,
  privateSubmission: true, priority: "normal", tipSol: null, trigger: null, ...over,
});
const spec = (e: OrderSpec["entry"], exits: OrderSpec["exits"] = []): OrderSpec =>
  ({ version: 1, entry: e, exits, source: "model", warnings: [] }) as OrderSpec;

test("two readers agree on the trade, not the wording", () => {
  const a = spec(entry(), [{ id: "a", trigger: { kind: "priceMultiple", value: 2 }, amount: { kind: "percentOfPosition", value: 33 } }]);
  const b = spec(entry({ token: "SOL", slippageBps: 100 }), [{ id: "zz", trigger: { kind: "priceMultiple", value: 2 }, amount: { kind: "percentOfPosition", value: 33.33 } }]);
  assert.ok(sameTrade(a, b));
  const half = spec(null, [{ id: "a", trigger: { kind: "priceAbsolute", value: 100 } as never, amount: { kind: "percentOfPosition", value: 50 } }]);
  const all = spec(null, [{ id: "a", trigger: { kind: "priceAbsolute", value: 100 } as never, amount: { kind: "percentOfPosition", value: 100 } }]);
  assert.ok(!sameTrade(half, all), "all of it and half of it are different trades");
});

test("a resting sell and an exit on coins held are one trade; the whole holding as a count is 100%", () => {
  const rest = spec(entry({ side: "sell", amount: { kind: "percentOfPosition", value: 50 }, trigger: { kind: "priceAbsolute", value: 180 } as never }));
  const exit = spec(null, [{ id: "x", trigger: { kind: "priceAbsolute", value: 180 } as never, amount: { kind: "percentOfPosition", value: 50 } }]);
  assert.ok(sameTrade(rest, exit));
  const counted = spec(entry({ side: "sell", amount: { kind: "tokens", value: 1234 } }));
  assert.deepEqual(canonical(counted, 1234).entry!.amount, { kind: "percentOfPosition", value: 100 });
});

function stub(answers: Record<string, unknown>): typeof fetch {
  return (async (_url: string, init: { body: string }) => {
    const model = JSON.parse(init.body).model as string;
    const a = answers[model];
    if (a === "down") throw new Error("down");
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(a) } }] }));
  }) as unknown as typeof fetch;
}
const P = (model: string): Provider => ({ name: model, url: "https://x", key: "k", model });
const order = (s: OrderSpec) => ({ version: 1, intent: { kind: "order", spec: s }, warnings: [] });

test("when the readers disagree on what to trade, nothing is traded", async () => {
  const half = spec(null, [{ id: "a", trigger: { kind: "priceAbsolute", value: 100 } as never, amount: { kind: "percentOfPosition", value: 50 } }]);
  const all = spec(null, [{ id: "a", trigger: { kind: "priceAbsolute", value: 100 } as never, amount: { kind: "percentOfPosition", value: 100 } }]);
  const out = await readTwice("s", "u", 10, { primary: [P("one")], second: P("two"), fetchImpl: stub({ one: order(half), two: order(all) }) });
  assert.ok(out.ok);
  assert.equal(out.ok && out.compiled.intent.kind, "refusal");
  assert.equal(out.checked, "disagreed");
});

test("when they agree the order goes; when the checker is down the first reader still answers", async () => {
  const s = spec(entry());
  const agreed = await readTwice("s", "u", 10, { primary: [P("one")], second: P("two"), fetchImpl: stub({ one: order(s), two: order(s) }) });
  assert.equal(agreed.ok && agreed.compiled.intent.kind, "order");
  assert.equal(agreed.checked, "agreed");
  const down = await readTwice("s", "u", 10, { primary: [P("one")], second: P("two"), fetchImpl: stub({ one: order(s), two: "down" }) });
  assert.equal(down.ok && down.compiled.intent.kind, "order");
  assert.equal(down.checked, "unchecked");
});

test("a buy that names no coin is the coin on screen (the user's rule, 4 Dec 2026)", () => {
  const picked = { version: 1, intent: { kind: "order", spec: spec(entry()) }, source: "model", warnings: [] } as never;
  assert.equal(guardSentence("buy $100", picked), null);
  assert.equal(normaliseSpeech("buy 100 bucks"), "buy $100 of this");
  assert.equal(normaliseSpeech("buy $1,000, stop at -10%"), "buy $1,000 of this, stop at -10%");
  assert.equal(normaliseSpeech("buy thirty five dollars of it"), "buy $35 of this");
});

test("the default slippage cannot stand in for a number the person said", () => {
  /* "sell everything at 3x" with the target dropped: the 3 must be missing. */
  assert.deepEqual(unplacedNumbers("buy $100 of sol, sell everything at 3x", spec(entry())), ["3x"]);
});

test("speech: 'a hundred and fifty' is one number, a comma ends one, '100$' is $100", () => {
  assert.equal(normaliseSpeech("put a hundred and fifty dollars in sol").trim(), "put $150 in sol");
  assert.match(normaliseSpeech("at one hundred and sixty, twenty five percent at one eighty"), /at 160, 25% at 180/);
  assert.match(normaliseSpeech("buy 100$ of sol"), /buy \$100 of sol/);
});

test("one slipped letter in cipher's own words is fixed; coins and short words are not", () => {
  assert.equal(fixSpelling("show my oredrs"), "show my orders");
  assert.equal(fixSpelling("what ordesr do i have"), "what orders do i have");
  assert.equal(fixSpelling("cancel my tsops"), "cancel my stops");
  assert.equal(fixSpelling("buy catboy"), "buy catboy");
  assert.equal(fixSpelling("buy bonk"), "buy bonk");
});
