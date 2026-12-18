/*
 * THE SANA HUNT, 19 Dec 2026. Every sentence here placed the wrong trade, or
 * a trade nobody asked for, on the day it was found. They run the whole road
 * sana.tsx takes (scripts/street/pipeline.ts), not one parser on its own.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { read, show, type Screen } from "../../../scripts/street/pipeline.ts";
import { answered, isAnswer } from "../answer.ts";
import { choose } from "../choose.ts";
import { compile } from "../compile.ts";
import { liveQuery, liveRules } from "../../live/say.ts";

const SOL: Screen = { label: "SOL", price: 100 };
const says = (text: string, want: string, screen = SOL) => assert.equal(show(read(text, screen)), want, text);
const noTrade = (text: string, screen = SOL) => {
  const o = read(text, screen);
  assert.notEqual(o.kind, "order", `${text} → ${show(o)}`);
};

test("sentences that only mention a trade never place one", () => {
  const lines = readFileSync(resolve(import.meta.dirname, "../../../scripts/street/traps.txt"), "utf8").split("\n").map((l) => l.trim());
  for (const l of lines) if (l && !l.startsWith("#")) noTrade(l);
});

test("phone characters mean what they look like", () => {
  noTrade("don’t sell my sol");
  noTrade("Don’t buy $50 of sol");
  says("buy $500 of SOL and stop it at −10%", "ORDER buy $500 sol NOW | sell 100% @-10%");
  says("buy $500 of SOL and stop it at –10%", "ORDER buy $500 sol NOW | sell 100% @-10%");
  says("sell a third at 2×, stop the rest at −50%", "ORDER (held) | sell 33% @2x | sell 67% @-50%");
  says("sell ½ of my sol", "ORDER sell 50% sol NOW");
  says("buy ＄100 of sol", "ORDER buy $100 sol NOW");
  noTrade("buy $100–$200 of sol");
});

test("a sell that waits for a level does not sell now", () => {
  says("sell half at 2x", "ORDER (held) | sell 50% @2x");
  says("sell half my sol at 2x", "ORDER (held) | sell 50% @2x");
  says("sell everything at 2x", "ORDER (held) | sell 100% @2x");
  says("sell a third at 2x, a third at 3x and the rest at 5x", "ORDER (held) | sell 33% @2x | sell 33% @3x | sell 34% @5x");
  /* 1.5x was read as the price "$1". */
  says("sell 60% at 1.5x and stop the rest at $70", "ORDER (held) | sell 60% @1.5x | sell 40% @$70(below)");
});

test("a stop beside a target on coins held is live now, not after the target fills", () => {
  says("sell half at $120, stop the rest at -20%", "ORDER (held) | sell 50% @$120 | sell 50% @-20%");
});

test("a number said as a stop is never the size of the buy", () => {
  noTrade("buy eth, sl $3400", { label: "ETH", price: 4000 });
  noTrade("buy sol if it drops to $80. sl $90 and tp at $200");
  noTrade("buy wif sl $0.68", { label: "WIF", price: 0.8 });
});

test("a comma that is not a thousands comma is asked about, never dropped", () => {
  noTrade("buy 1,5 sol");
  noTrade("buy 0,001 sol");
  says("buy $1,500 of sol at 95", "ORDER buy $1500 sol @$95");
  says("buy $1,00,000 of sol", "ORDER buy $100000 sol NOW");
});

test("a target said under the price is refused, however the number is written", () => {
  noTrade("take profit on my btc at 85k", { label: "BTC", price: 100000 });
  noTrade("stop at 110k", { label: "BTC", price: 100000 });
});

test("a condition with no price in it is not an order to trade now", () => {
  for (const s of ["sell my sol at a profit", "sell my sol at the top", "buy $50 of sol at the bottom", "buy $50 of sol at a good price"]) noTrade(s);
});

test("'move my stop' still moves it", () => {
  says("move my stop to 90", "ORDER (held) | sell 100% @$90(below)");
  says("raise my stop to 95", "ORDER (held) | sell 100% @$95(below)");
});

test("the button Sana offers is the order it shows", () => {
  const o = read("my friend said buy $50 of sol, stop at 90", SOL);
  assert.ok(o.kind === "asked" && o.compiled.intent.kind === "clarify");
  const [b] = o.compiled.intent.options;
  says(b.sentence, "ORDER buy $50 sol NOW | sell 100% @$90(below)");
});

test("an answer is put back into its whole sentence, and read like any other", () => {
  assert.equal(answered("buy {} of sol, stop at 90", "$500", "size"), "buy $500 of sol, stop at 90");
  assert.equal(answered("buy {} of sol", "500", "size"), "buy $500 of sol");
  assert.equal(answered("buy {} of sol", "500 dollars", "size"), "buy $500 of sol");
  assert.equal(answered("stop at {}", "20", "percent"), "stop at 20%");
  assert.equal(answered("stop at {}", "−20%", "percent"), "stop at -20%");
  /* It used to become "$90%". */
  assert.equal(answered("stop at {}", "$90", "percent"), "stop at $90");
  assert.equal(answered("sell half at {}", ".5", "price"), "sell half at $0.5");
  assert.ok(isAnswer("half", "size"));
  for (const s of ["-500", "no", "what's my p&l", "actually make it 500", "500 and stop at 90"]) assert.equal(isAnswer(s, "size"), false, s);
});

test("a no is a no before any question is asked", () => {
  const ctx = { symbol: "SOL", label: "SOL", interval: "1h" as const, hasPosition: true, price: 100 };
  for (const s of ["don't buy sol", "never sell sol", "i'm not buying sol"]) {
    const i = choose(compile(s, ctx), null, s, 100, "SOL").intent;
    assert.notEqual(i.kind, "clarify", s);
    assert.notEqual(i.kind, "order", s);
  }
});

test("on a real account she never answers from the paper ledger", () => {
  for (const a of ["cancelAll", "cancelStops", "cancelTargets"] as const) assert.match(liveRules(a), /haven't cancelled anything/);
  for (const q of ["position", "equity", "pnl", "fills", "fees"]) assert.ok(liveQuery(q), q);
  assert.equal(liveQuery("market"), null);
});
