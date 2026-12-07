import { test } from "node:test";
import assert from "node:assert/strict";
import { compile } from "../compile.ts";
import { choose } from "../choose.ts";
import { validateOrder } from "../validate.ts";
import { canYou } from "../guards/can-you.ts";
import { misspeltOpenCoin } from "../guards/open-coin.ts";

/*
 * The street exam, 4 Dec 2026: 185 clear orders came back asked or refused.
 * The user's rulings on them, kept here so none of them comes back.
 */

const SOL = { symbol: "SOL", label: "SOL", interval: "1h" as const, hasPosition: true, price: 140, heldQty: 1e9 };

function entry(text: string, ctx = SOL) {
  const i = compile(text, ctx).intent;
  assert.equal(i.kind, "order", text);
  return i.kind === "order" ? i.spec : null!;
}

test('"can you buy …" answers "Yes, I can." and trades nothing; the button is the instruction', () => {
  for (const said of ["can you buy 2.5k of sol", "hey sana can you buy $100 of sol?", "could you sell half my sol", "can you get out of sol"]) {
    const i = compile(said, SOL).intent;
    assert.equal(i.kind, "clarify", said);
    if (i.kind !== "clarify") continue;
    assert.equal(i.question, "Yes, I can.");
    assert.equal(compile(i.options[0].sentence, SOL).intent.kind, "order", i.options[0].sentence);
  }
  /* Whichever reader found the order: a model order through choose() too. */
  const modelOrder = compile("buy $50 of sol", SOL);
  assert.equal(choose(compile("can you $50 sol", SOL), modelOrder, "can you $50 sol").intent.kind, "clarify");
  /* Showing is not trading. */
  assert.notEqual(compile("can you show my orders", SOL).intent.kind, "clarify");
  assert.equal(canYou("buy $50 of sol"), null);
});

test("a count written against a coin's name is coins; 'of' and a large count of a major still ask", () => {
  for (const [said, n] of [["buy 2 sol", 2], ["buy 0.5 eth", 0.5], ["sell 1 sol", 1], ["get me 2 and a half sol", 2.5]] as const) {
    const a = entry(said).entry!.amount;
    assert.deepEqual([a.kind, a.value], ["tokens", n], said);
  }
  assert.equal(compile("buy 500 of sol", SOL).intent.kind, "clarify");
  assert.equal(compile("buy 500 sol", SOL).intent.kind, "clarify");
});

test("money said as slang or misspelt keeps its size", () => {
  for (const [said, usd] of [
    ["buy 50 bukcs of sol", 50], ["buy 2.5k of sol", 2500], ["buy a grand of sol", 1000], ["put 2 grnad into eth", 2000],
    ["scoop fifty dollars of sol", 50], ["snag $50 of sol", 50], ["biy $30 sol", 30], ["do one thing, buy $40 of sol", 40],
    ["500 dollar ka sol le lo", 500], ["sol mein 100 dollar daal do", 100], ["buy $1,000 of SOL. Sell 40% at 2x", 1000],
  ] as const) {
    const a = entry(said).entry!.amount;
    assert.deepEqual([a.kind, a.value], ["usd", usd], said);
  }
});

test("stops and trails said every way traders say them", () => {
  for (const said of ["buy $100 of sol, max loss 10%", "buy $100 of sol with a 10% stop loss", "buy $100 of sol sl 10%", "buy $100 of sol, cut it at minus 10 percent"]) {
    assert.deepEqual(entry(said).exits.map((x) => x.trigger), [{ kind: "drawdownFromEntry", percent: 10 }], said);
  }
  for (const said of ["buy $100 of sol with a 15% trailing stop", "buy $100 of sol and trial it 15%"]) {
    assert.deepEqual(entry(said).exits.map((x) => x.trigger), [{ kind: "trailingStop", percent: 15 }], said);
  }
  assert.ok(entry("trailing stop at 10%").exits.some((x) => x.trigger.kind === "trailingStop"));
  const ladder = entry("buy 500$ of sol tp1 160 for 50% tp2 200 for 50%").exits;
  assert.deepEqual(ladder.map((x) => [x.trigger.kind === "priceAbsolute" && x.trigger.value, x.amount.value]), [[160, 50], [200, 50]]);
  assert.ok(entry("buy $100 of sol and sell when it doulbes").exits.some((x) => x.trigger.kind === "priceMultiple"));
});

test("getting out, and a buy with no coin, mean the coin on screen", () => {
  for (const said of ["get me out of sol", "sab bech do", "cloes sol"]) {
    const e = entry(said).entry!;
    assert.deepEqual([e.side, e.amount.kind, e.amount.value], ["sell", "percentOfPosition", 100], said);
  }
  assert.equal(entry("buy 100 bucks").entry!.token, "this");
});

test("only a swap of neighbouring letters in the open coin's name is fixed — never a changed letter", () => {
  const CAT = { ...SOL, symbol: "CATBOY", label: "CATBOY", price: 0.0004 };
  assert.equal(entry("buy $25 of actboy", CAT).entry!.token, "catboy");
  assert.equal(misspeltOpenCoin("stream", "SCREAM"), false);
  assert.equal(misspeltOpenCoin("scream", "$SCREAM"), false);
});

test("a sell above the price only waits: up to 10x it is placed with a note, not refused", () => {
  const ctx = { price: 140, cashUsd: 10_000, position: 1e9 } as never;
  const ladder = entry("buy $200 of sol, take 25% off at 160, 25% at 180 and 50% at 220");
  assert.ok(validateOrder(ladder, ctx).every((p) => p.severity !== "error"));
  const bonk = entry("sell all my bonk at 0.00004", { ...SOL, symbol: "BONK", label: "BONK", price: 0.00002 });
  assert.ok(validateOrder(bonk, { price: 0.00002, cashUsd: 10_000, position: 1e9 } as never).every((p) => p.severity !== "error"));
  /* A buy far under the price is still a misheard number until said again. */
  const far = entry("buy $100 of sol at 21");
  assert.ok(validateOrder(far, ctx).some((p) => p.severity === "error"));
});

test("the last seven of the 4 Dec exam", () => {
  for (const [said, usd] of [["$50 sol.", 50], ["fifty dollars sol", 50], ["one hundred$ of sol pls", 100], ["by 50 dolasr of sol", 50]] as const) {
    const e = entry(said).entry!;
    assert.deepEqual([e.side, e.amount.kind, e.amount.value], ["buy", "usd", usd], said);
  }
  /* "sl 10" on a coin at 140 can only be 10%; "sl 120" stays a price. */
  assert.deepEqual(entry("i want to buy $100 sol sl 10").exits[0].trigger, { kind: "drawdownFromEntry", percent: 10 });
  assert.equal(entry("buy $100 sol sl 120").exits[0].trigger.kind, "priceAbsolute");
  assert.equal(entry("buy $100 sol sl $10").exits[0].trigger.kind, "priceAbsolute");
  /* A question the words already answered gives way to the complete reading. */
  const ask = (question: string) => ({ ...compile("buy 500 of sol", SOL), intent: { kind: "clarify", question, options: [] } }) as never;
  const g = compile("buy 2.5k of sol", SOL);
  assert.equal(choose(g, ask("Do you want $2500 worth of SOL or 2500 SOL tokens?"), "buy 2.5k of sol").intent.kind, "order");
  const st = "buy $100 of sol with stop at 120 and target at 180";
  assert.equal(choose(compile(st, SOL), ask("Should the stop and target apply to the whole position or split it?"), st).intent.kind, "order");
  /* …but not when the sentence did leave it open. */
  assert.equal(choose(compile("buy 500 of sol", SOL), ask("$500 or 500 SOL?"), "buy 500 of sol").intent.kind, "clarify");
});

test("'how should the stop and take profit be sized?' and 'what amount?' are answered by the words", () => {
  const ask = (question: string) => ({ ...compile("buy 500 of sol", SOL), intent: { kind: "clarify", question, options: [] } }) as never;
  for (const st of ["pls buy $100 sol sl 120 tp 180", "Buy $100 of sol, take profit at 180 and stop loss at 120."]) {
    assert.equal(choose(compile(st, SOL), ask("How should the stop loss and take profit be sized?"), st).intent.kind, "order", st);
  }
  assert.equal(choose(compile("i want to sell my sol at 180", SOL), ask("What amount of SOL do you want to sell at $180?"), "i want to sell my sol at 180").intent.kind, "order");
  /* A size in the words means the question was real. */
  const half = "buy $100 of sol, sell half at 180, stop at 120";
  assert.equal(choose(compile(half, SOL), ask("How should the stop be sized?"), half).intent.kind, "clarify");
});

test("'take profit on half' with no price is a sell of half now, not a question", () => {
  const ask = (question: string) => ({ ...compile("buy 500 of sol", SOL), intent: { kind: "clarify", question, options: [] } }) as never;
  const q = ask("What price or condition should the take profit use for selling half?");
  for (const st of ["take profit on half", "Take profit on half.", "take some profits off 30%"]) {
    assert.equal(choose(compile(st, SOL), q, st).intent.kind, "order", st);
  }
  /* A price in the words: the question stands. */
  const at = "take profit on half at 180";
  assert.equal(choose(compile(at, SOL), q, at).intent.kind, "clarify");
});

test("the coin on screen misspelt by one moved letter is still that coin; others are not", () => {
  assert.equal(misspeltOpenCoin("lsoana", "solana"), true);
  assert.equal(misspeltOpenCoin("sloana", "solana"), true);
  assert.equal(misspeltOpenCoin("actboy", "catboy"), true);
  assert.equal(misspeltOpenCoin("stream", "scream"), false); // a changed letter, two real coins
  assert.equal(misspeltOpenCoin("sonala", "solana"), false); // letters far apart
  assert.equal(misspeltOpenCoin("lsoan", "solan"), false); // a move only in six letters or more
});

test("'stop loss at $120' is a stop; asking 'stop or take profit?' is answered by the words", () => {
  const ask = (question: string) => ({ ...compile("buy 500 of sol", SOL), intent: { kind: "clarify", question, options: [] } }) as never;
  const q = ask("Is the $120 meant as a stop loss (price below entry) or a take profit (price above entry)?");
  const st = "Buy $100 of sol, stop loss at $120.";
  assert.equal(choose(compile(st, SOL), q, st, 140).intent.kind, "order");
  /* Without the price, or with the "stop" above the market, it still asks. */
  assert.equal(choose(compile(st, SOL), q, st).intent.kind, "clarify");
  const above = "buy $100 of sol, stop loss at $160";
  assert.equal(choose(compile(above, SOL), q, above, 140).intent.kind, "clarify");
});
