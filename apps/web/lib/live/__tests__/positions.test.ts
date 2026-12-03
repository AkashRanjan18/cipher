import test from "node:test";
import assert from "node:assert/strict";
import { assemble } from "../positions.ts";

test("P&L is measured on coins with a known cost; coins without one show value only; dust is left off", () => {
  const rows = assemble({
    held: { A: { amount: "2000000", decimals: 6 }, B: { amount: "5", decimals: 0 }, C: { amount: "1", decimals: 0 } },
    prices: new Map([["A", { usd: 15 }], ["B", { usd: 2 }], ["C", { usd: 0.001 }]]),
    symbols: new Map([["A", "AAA"]]),
    booked: new Map([["A", { qty: BigInt(2_000_000), costUsd: 20, realisedUsd: 1 }]]),
    minUsd: 0.01,
  });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].symbol, "AAA");
  assert.equal(rows[0].pnlUsd, 10);
  assert.equal(rows[0].pnlPct, 50);
  assert.equal(rows[1].costUsd, null);
  assert.equal(rows[1].pnlUsd, null);
});
