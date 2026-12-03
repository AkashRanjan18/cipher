/* What a real position cost, and what selling it booked. */
import test from "node:test";
import assert from "node:assert/strict";
import { applyFill, reconcile, slippageBps, EMPTY } from "../ledger.ts";

const B = (n: number) => BigInt(n);

test("two buys average their cost", () => {
  const p = applyFill(applyFill(EMPTY, { side: "buy", qty: B(100), usd: 10 }), { side: "buy", qty: B(100), usd: 30 });
  assert.equal(p.qty, B(200));
  assert.equal(p.costUsd, 40);
});

test("selling half books half the cost against the proceeds", () => {
  const p = applyFill(applyFill(EMPTY, { side: "buy", qty: B(200), usd: 40 }), { side: "sell", qty: B(100), usd: 50 });
  assert.equal(p.qty, B(100));
  assert.equal(p.costUsd, 20);
  assert.equal(p.realisedUsd, 30);
});

test("selling everything leaves no cost behind", () => {
  const p = applyFill(applyFill(EMPTY, { side: "buy", qty: B(3), usd: 10 }), { side: "sell", qty: B(3), usd: 4 });
  assert.equal(p.qty, B(0));
  assert.equal(p.costUsd, 0);
  assert.ok(Math.abs(p.realisedUsd + 6) < 1e-9);
});

test("a sell bigger than the known position books only the known part and clamps at zero", () => {
  const p = applyFill(applyFill(EMPTY, { side: "buy", qty: B(100), usd: 10 }), { side: "sell", qty: B(200), usd: 40 });
  assert.equal(p.qty, B(0));
  assert.equal(p.realisedUsd, 10, "half the proceeds (20) against the 10 it cost");
});

test("coins that only ever arrived by transfer book nothing", () => {
  assert.deepEqual(applyFill(EMPTY, { side: "sell", qty: B(50), usd: 99 }), EMPTY);
});

test("a stop that fired outside cipher shrinks the cost with the coins", () => {
  const r = reconcile({ qty: B(200), costUsd: 40, realisedUsd: 0 }, B(50));
  assert.equal(r.qty, B(50));
  assert.equal(r.costUsd, 10);
});

test("coins arriving by transfer carry no cost", () => {
  const r = reconcile({ qty: B(100), costUsd: 10, realisedUsd: 0 }, B(150));
  assert.equal(r.qty, B(150));
  assert.equal(r.basisQty, B(100));
  assert.equal(r.costUsd, 10);
});

test("slippage is measured against the quote", () => {
  assert.equal(slippageBps(1000, 990), 100);
  assert.equal(slippageBps(1000, 1010), -100);
  assert.equal(slippageBps(0, 5), null);
});
