import { test } from "node:test";
import assert from "node:assert/strict";
import { FLOWS } from "../flows.ts";
import { ledgerAt, pathTo, priceAt, SOLD_HALF, SPEND, STOP, STOPPED, TARGET } from "../story.ts";

test("the story is the Take profit example, number for number", () => {
  const f = FLOWS.find((x) => x.name === "Take profit")!;
  assert.equal(f.usd, SPEND);
  assert.ok(f.say.includes(`stop at -${Math.round((1 - STOP) * 100)}%`) && f.say.includes(`half at ${TARGET}x`));
});

test("each order fills where the line crosses it, and not before", () => {
  assert.equal(priceAt(SOLD_HALF), TARGET);
  assert.equal(priceAt(STOPPED), STOP);
  for (let p = 0; p < SOLD_HALF; p += 0.001) assert.ok(priceAt(p) < TARGET && priceAt(p) > STOP, `at ${p}`);
  for (let p = SOLD_HALF; p < STOPPED; p += 0.001) assert.ok(priceAt(p) > STOP, `at ${p}`);
});

test("the money: half at double returns the stake, the stop returns the rest", () => {
  assert.ok(Math.abs(ledgerAt(SOLD_HALF).banked - 196.04) < 0.1);
  const end = ledgerAt(1);
  assert.equal(end.holding, 0);
  assert.ok(Math.abs(end.banked - 274.25) < 0.1, String(end.banked));
  /* Nothing moves once everything is sold. */
  assert.equal(ledgerAt(STOPPED).banked, end.banked);
});

test("the drawn line always ends at the moment it is asked for", () => {
  for (const p of [0, 0.3, 0.62, 1]) assert.deepEqual(pathTo(p).at(-1), [p, priceAt(p)]);
});
