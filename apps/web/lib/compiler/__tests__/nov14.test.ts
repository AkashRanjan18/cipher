/*
 * The bugs found on 14 Nov 2026, each pinned by the sentence that showed it.
 * Every one was a sentence that produced the wrong order, the wrong action,
 * or a question about a coin that does not exist.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { arm, emptyEngine, onPrice } from "@cipher/shared";
import type { Compiled, OrderSpec } from "@cipher/shared";
import { compile } from "../compile.ts";
import { choose } from "../choose.ts";
import { unplacedNumbers, unsupported } from "../unconsumed.ts";
import { fireRule } from "../../triggers/execute.ts";
import { openAccount } from "../../account/paper.ts";

const SOL = "So11111111111111111111111111111111111111112";
const ctx = { symbol: SOL, label: "SOL", interval: "1h" as const, hasPosition: true, price: 112, heldQty: 5 };
const read = (s: string) => compile(s, ctx).intent;
const spec = (s: string): OrderSpec => {
  const i = read(s);
  assert.equal(i.kind, "order", s);
  return (i as Extract<typeof i, { kind: "order" }>).spec;
};
const asModel = (s: OrderSpec): Compiled => ({ version: 1, intent: { kind: "order", spec: s }, source: "model", warnings: [] });

test("a number said twice has to be placed twice", () => {
  const said = "buy $100 sol at 100";
  const right = spec(said);
  assert.deepEqual(right.entry?.trigger, { kind: "priceAbsolute", value: 100 });
  /* The reading that dropped the limit and bought at the market. */
  const dropped: OrderSpec = { ...right, entry: { ...right.entry!, trigger: null } };
  assert.deepEqual(unplacedNumbers(said, right), []);
  assert.equal(unplacedNumbers(said, dropped).length, 1);
  const picked = choose(compile(said, ctx), asModel(dropped), said);
  assert.equal(picked.source, "grammar", "the reading that kept the limit wins");
});

test("two coins in one sentence is not an order for the first", () => {
  const said = "buy $50 of sol and $50 of bonk";
  const picked = choose(compile(said, ctx), null, said);
  assert.equal(picked.intent.kind, "refusal");
});

test("a misspelt dollar is still a dollar, not a coin", () => {
  for (const s of ["by 50 dolars of sol", "buy 50 dollers of sol"]) {
    assert.deepEqual(spec(s).entry?.amount, { kind: "usd", value: 50 }, s);
    assert.equal(spec(s).entry?.token, "sol", s);
  }
});

test("a sell that names no coin means the coin on screen", () => {
  for (const [s, pct] of [
    ["sell everything", 100],
    ["sell half", 50],
    ["dump 25%", 25],
    ["close my position", 100],
    ["exit", 100],
    ["sel haf", 50],
  ] as const) {
    const e = spec(s).entry!;
    assert.equal(e.side, "sell", s);
    assert.equal(e.token, "sol", s);
    assert.deepEqual(e.amount, { kind: "percentOfPosition", value: pct }, s);
  }
  assert.equal(spec("sell half bonk").entry?.token, "bonk", "a named coin is left alone");
});

test("cancelling one kind of order does not cancel the rest", () => {
  const action = (s: string) => {
    const i = read(s);
    return i.kind === "rules" ? i.action : i.kind;
  };
  assert.equal(action("cancel my stop"), "cancelStops");
  assert.equal(action("remove the stop loss"), "cancelStops");
  assert.equal(action("cancel my tp"), "cancelTargets");
  assert.equal(action("cancel all orders"), "cancelAll");
  assert.equal(action("cancel my orders"), "cancelAll");
  assert.equal(action("cancel my stop and target"), "cancelAll");
});

test("what cipher cannot do is refused by name, never dropped", () => {
  for (const s of [
    "buy $100 of sol tomorrow",
    "buy $100 of sol in 10 minutes",
    "sell 25% every time it goes up 10%",
    "short sol with $100",
  ]) {
    assert.ok(unsupported(s, null), s);
  }
  for (const s of ["buy $100 of sol", "sell half at 150", "buy $50 of sol if it drops 5%"]) {
    assert.equal(unsupported(s, null), null, s);
  }
  /* An order read out of such a sentence does not go through. */
  const said = "buy $100 of sol tomorrow";
  const picked = choose(compile(said, ctx), null, said);
  assert.equal(picked.intent.kind, "refusal");
});

test("ordinary words are not coins", () => {
  for (const s of ["sell at breakeven", "sell when im up 50 bucks", "sell if i lose $20"]) {
    const i = read(s);
    if (i.kind === "clarify") assert.doesNotMatch(i.question, /breakeven|\bim\b|lose/i, s);
  }
});

test("an order that mentions a day does not change the chart", () => {
  assert.notEqual(read("dca 100 into sol every day").kind, "navigate");
  assert.equal(read("show me the daily chart").kind, "navigate");
});

test("questions about the account are understood without punctuation", () => {
  for (const s of ["whats my balance", "balance", "my pnl", "how am i doing"]) {
    assert.equal(read(s).kind, "query", s);
  }
});

test("a stop moved up into profit does not sell the position", () => {
  /* Bought at $90, now $112, "stop loss at $100": below the market, above the
     entry. Inferred from the entry it was a target already reached. */
  const fire = (value: number, basis: number, direction: "above" | "below", px: number) => {
    const s = emptyEngine();
    arm(s, {
      rule: { id: "x", trigger: { kind: "priceAbsolute", value, direction }, amount: { kind: "tokens", value: 5 } },
      market: SOL,
      at: 1,
      entryPrice: basis,
    });
    const step = onPrice(s, SOL, px, 2);
    if (step.fire.length === 0) return "waiting";
    const a = openAccount(1000);
    a.positions[SOL] = { qty: 5, costBasis: basis };
    return fireRule(a, step.fire[0], { mark: px, ts: 2 }).kind;
  };
  assert.equal(fire(100, 90, "below", 112), "waiting");
  assert.equal(fire(100, 90, "below", 99), "filled", "and it is a market order when it does fire");
  assert.equal(fire(150, 200, "above", 112), "waiting", "a target below the entry waits for its price too");
  assert.equal(fire(150, 200, "above", 151), "filled");
});

test("a stop said as a sentence is a stop, not a question about the buy", () => {
  for (const [s, pct] of [
    ["can you buy me $100 of hype, and make sure i get out when it's down 10 percentage", 10],
    ["buy $50 of bonk and sell it if it drops 15%", 15],
    ["ape 20 bucks into wif, bail if it falls by 25 percent", 25],
  ] as const) {
    const o = spec(s);
    assert.equal(o.entry?.trigger, null, s);
    assert.deepEqual(o.exits.map((x) => x.trigger), [{ kind: "drawdownFromEntry", percent: pct }], s);
  }
  /* A condition with no number is still asked about. */
  assert.equal(read("buy $100 of sol when it dips").kind, "clarify");
  /* And the question is never built from a sentence it would drop a number from. */
  const i = read("buy $100 of hype and leave when it loses about 10");
  if (i.kind === "clarify") {
    for (const o of i.options ?? []) assert.match(o.sentence, /10\b.*10|10.*\b10/, o.sentence);
  }
});
