import { test } from "node:test";
import assert from "node:assert/strict";
import { addLine, FLOOR_MS, poolLiquidityUsd, rebase, shown, type Activity } from "../live-flow.ts";

/* SOL at $150 in every line: usd / sol = 150. */
const line = (extra: object) => ({ m: "M", usd: 150e-6, sol: 1e-6, ...extra });
const JUP: Activity = { volumeUsd: 10_000, netBuyUsd: 500, buys: 40, sells: 30 };

test("each trade the relay sees is added to Jupiter's figures at once", () => {
  let f = addLine(undefined, line({ b: 1, bv: 2 }));
  f = addLine(f, line({ s: 2, sv: 1 }));
  const a = shown(JUP, f, 0);
  assert.equal(a.volumeUsd, 10_000 + 3 * 150);
  assert.equal(a.buys, 41);
  assert.equal(a.sells, 32);
  assert.equal(a.netBuyUsd, 500 + (2 - 1) * 150);
});

test("a price-only line (no trade) moves nothing but the pool figure", () => {
  const f = addLine(undefined, line({ l: 80 }));
  assert.deepEqual(shown(JUP, f, 0), JUP);
});

test("liquidity keeps Jupiter's figure and moves with the pool's SOL", () => {
  let f = addLine(undefined, line({ l: 80 }));
  assert.equal(poolLiquidityUsd(f, 6_000), 6_000);
  f = addLine(f, line({ l: 88, b: 1, bv: 8 }));
  assert.ok(Math.abs(poolLiquidityUsd(f, 6_000)! - 6_600) < 1e-6);
  /* Jupiter reads again and now says 6,600: measured from the new line. */
  f = rebase(f, JUP, 0)!;
  assert.equal(poolLiquidityUsd(f, 6_600), 6_600);
  /* No Jupiter figure: nothing to scale, so nothing is invented. */
  assert.equal(poolLiquidityUsd(f, null), null);
});

test("a Jupiter read that has not caught up never makes volume jump down", () => {
  let f = addLine(undefined, line({ b: 5, bv: 10 })); // +$1,500, 5 buys on screen
  const before = shown(JUP, f, 1_000);
  f = rebase(f, JUP, 1_000)!;
  /* Jupiter's next read is a few seconds behind: it has none of those trades. */
  const after = shown(JUP, f, 1_500);
  assert.equal(after.volumeUsd, before.volumeUsd);
  assert.equal(after.buys, before.buys);
  /* A trade after the read is added on top, once. */
  f = addLine(f, line({ b: 1, bv: 1 }));
  assert.equal(shown(JUP, f, 2_000).volumeUsd, before.volumeUsd! + 150);
});

test("a Jupiter read that HAS the trades counts them once, not twice", () => {
  let f = addLine(undefined, line({ b: 5, bv: 10 }));
  f = rebase(f, JUP, 1_000)!;
  const caughtUp: Activity = { volumeUsd: 11_500, netBuyUsd: 2_000, buys: 45, sells: 30 };
  const a = shown(caughtUp, f, 1_500);
  assert.equal(a.volumeUsd, 11_500);
  assert.equal(a.buys, 45);
});

test("the floor lapses, so volume leaving a 24-hour window can fall again", () => {
  let f = addLine(undefined, line({ b: 1, bv: 10 }));
  f = rebase(f, JUP, 0)!;
  const lower: Activity = { volumeUsd: 9_000, netBuyUsd: 0, buys: 35, sells: 30 };
  assert.equal(shown(lower, f, FLOOR_MS - 1).volumeUsd, 10_000 + 1_500);
  assert.equal(shown(lower, f, FLOOR_MS).volumeUsd, 9_000);
});

test("net buying follows the trades both ways and has no floor", () => {
  let f = addLine(undefined, line({ s: 3, sv: 4 }));
  assert.equal(shown(JUP, f, 0).netBuyUsd, 500 - 600);
  f = rebase(f, JUP, 0)!;
  assert.equal(shown(JUP, f, 1).netBuyUsd, 500);
});

test("a coin Jupiter has not read yet shows no totals, not the relay's partial count", () => {
  const none: Activity = { volumeUsd: null, netBuyUsd: null, buys: null, sells: null };
  assert.deepEqual(shown(none, addLine(undefined, line({ b: 5, bv: 1 })), 0), none);
});

test("a bad pool figure from the wire is ignored, not shown", () => {
  const f = addLine(addLine(undefined, line({ l: 50 })), line({ l: -1 }));
  assert.equal(f.liqSol, 50);
  assert.equal(poolLiquidityUsd(undefined, 1_000), null);
});
