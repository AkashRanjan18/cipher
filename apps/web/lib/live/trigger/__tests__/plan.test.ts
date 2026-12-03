/*
 * How much money each real resting order holds. A mistake here locks up the
 * wrong coins with Jupiter, or places a stop that sells at once.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { planTriggers, SOL_MINT, type PlanInput } from "../plan.ts";

const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const base: PlanInput = {
  entry: null,
  exits: [],
  mint: MINT,
  label: "BONK",
  coinUsd: 0.00002,
  solUsd: 100,
  coinDecimals: 5,
  lamports: BigInt(500_000_000), // 0.5 SOL = $50
  held: BigInt(100_000_000_000), // 1,000,000 BONK = $20
  fill: null,
  capUsd: 25,
  now: 1_800_000_000_000,
};
const pct = (value: number) => ({ kind: "percentOfPosition" as const, value });
const at = (value: number, direction?: "above" | "below") => ({ kind: "priceAbsolute" as const, value, direction });
const ok = (r: ReturnType<typeof planTriggers>) => {
  if ("refusal" in r) assert.fail(r.refusal);
  return r.orders;
};

test("a stop on everything held is one single order below, holding every coin", () => {
  const [o] = ok(planTriggers({ ...base, exits: [{ id: "a", trigger: at(0.000015), amount: pct(100) }] }));
  assert.equal(o.orderType, "single");
  assert.equal(o.orderType === "single" && o.triggerCondition, "below");
  assert.equal(o.inputAmount, base.held);
  assert.equal(o.inputMint, MINT);
  assert.equal(o.outputMint, SOL_MINT);
});

test("a stop and a target on the same coins become ONE oco, never two orders holding them twice", () => {
  const orders = ok(planTriggers({ ...base, exits: [
    { id: "t", trigger: at(0.00003), amount: pct(100) },
    { id: "s", trigger: at(0.000015), amount: pct(100) },
  ] }));
  assert.equal(orders.length, 1);
  const o = orders[0];
  assert.equal(o.orderType, "oco");
  assert.ok(o.orderType === "oco" && o.tpPriceUsd === 0.00003 && o.slPriceUsd === 0.000015);
  assert.equal(o.inputAmount, base.held);
});

test("a ladder under one stop is one oco per target, the stop split across them", () => {
  const orders = ok(planTriggers({ ...base, exits: [
    { id: "t1", trigger: at(0.00003), amount: pct(50) },
    { id: "t2", trigger: at(0.00004), amount: pct(50) },
    { id: "s", trigger: at(0.000015), amount: pct(100) },
  ] }));
  assert.equal(orders.length, 2);
  assert.ok(orders.every((o) => o.orderType === "oco"));
  assert.equal(orders[0].inputAmount + orders[1].inputAmount, base.held);
});

test("orders that would hold more coins than the wallet has are refused, not trimmed", () => {
  const r = planTriggers({ ...base, exits: [
    { id: "t", trigger: at(0.00003), amount: pct(100) },
    { id: "s", trigger: at(0.000015), amount: pct(60) },
  ] });
  assert.ok("refusal" in r && /more BONK than you hold/.test(r.refusal));
});

test("a stop above the price now would sell at once, so it is refused", () => {
  const r = planTriggers({ ...base, exits: [{ id: "s", trigger: at(0.000025, "below"), amount: pct(100) }] });
  assert.ok("refusal" in r && /would sell at once/.test(r.refusal));
});

test("relative exits measure from the fill when the sentence bought first", () => {
  const fill = { price: 0.00002, qty: BigInt(60_000_000_000) }; // 600,000 BONK = $12
  const orders = ok(planTriggers({ ...base, fill, exits: [
    { id: "t", trigger: { kind: "priceMultiple", value: 2 }, amount: pct(100) },
    { id: "s", trigger: { kind: "drawdownFromEntry", percent: 50 }, amount: pct(100) },
  ] }));
  const o = orders[0];
  assert.ok(o.orderType === "oco" && Math.abs(o.tpPriceUsd - 0.00004) < 1e-12 && Math.abs(o.slPriceUsd - 0.00001) < 1e-12);
  assert.equal(o.inputAmount, fill.qty, "only what this buy delivered, not the whole wallet");
});

test("relative exits with no fill to measure from ask for a price", () => {
  const r = planTriggers({ ...base, exits: [{ id: "t", trigger: { kind: "priceMultiple", value: 2 }, amount: pct(100) }] });
  assert.ok("refusal" in r && /Say the price/.test(r.refusal));
});

test("an order under Jupiter's $10 floor is refused and says why", () => {
  const r = planTriggers({ ...base, exits: [{ id: "s", trigger: at(0.000015), amount: pct(25) }] });
  assert.ok("refusal" in r && /\$10/.test(r.refusal));
});

test("the real-money cap holds on resting orders too", () => {
  const r = planTriggers({ ...base, held: BigInt(500_000_000_000), exits: [{ id: "s", trigger: at(0.000015), amount: pct(100) }] });
  assert.ok("refusal" in r && /capped at \$25/.test(r.refusal));
});

test("a limit buy spends SOL, waits below the price, and keeps SOL back for fees", () => {
  const [o] = ok(planTriggers({ ...base, entry: { side: "buy", trigger: at(0.000015), amount: { kind: "usd", value: 20 } } }));
  assert.equal(o.inputMint, SOL_MINT);
  assert.equal(o.outputMint, MINT);
  assert.equal(o.inputAmount, BigInt(200_000_000));
  assert.ok(o.orderType === "single" && o.triggerCondition === "below" && o.triggerPriceUsd === 0.000015);
  const poor = planTriggers({ ...base, lamports: BigInt(205_000_000), entry: { side: "buy", trigger: at(0.000015), amount: { kind: "usd", value: 20 } } });
  assert.ok("refusal" in poor && /for fees/.test(poor.refusal));
});

test("a limit buy above the price is refused: there is no buy stop", () => {
  const r = planTriggers({ ...base, entry: { side: "buy", trigger: at(0.00003), amount: { kind: "usd", value: 20 } } });
  assert.ok("refusal" in r && /not below/.test(r.refusal));
});

test("a limit buy with one target and one stop on all of it is a single otoco", () => {
  const [o] = ok(planTriggers({ ...base, entry: { side: "buy", trigger: at(0.000015), amount: { kind: "usd", value: 20 } }, exits: [
    { id: "t", trigger: { kind: "priceMultiple", value: 2 }, amount: pct(100) },
    { id: "s", trigger: { kind: "drawdownFromEntry", percent: 20 }, amount: pct(100) },
  ] }));
  assert.ok(o.orderType === "otoco" && Math.abs(o.tpPriceUsd - 0.00003) < 1e-12 && Math.abs(o.slPriceUsd - 0.000012) < 1e-12);
});

test("a resting sell above the price is a target", () => {
  const [o] = ok(planTriggers({ ...base, entry: { side: "sell", trigger: at(0.00003), amount: pct(100) } }));
  assert.ok(o.orderType === "single" && o.triggerCondition === "above");
});

test("a trailing stop passes its distance in basis points", () => {
  const [o] = ok(planTriggers({ ...base, exits: [{ id: "t", trigger: { kind: "trailingStop", percent: 30 }, amount: pct(100) }] }));
  assert.ok(o.orderType === "single" && o.trailingBps === 3000 && o.triggerPriceUsd === undefined);
});

test("time exits are refused with real money", () => {
  const r = planTriggers({ ...base, exits: [{ id: "t", trigger: { kind: "duration", seconds: 3600 }, amount: pct(100) }] });
  assert.ok("refusal" in r && /time/.test(r.refusal));
});
