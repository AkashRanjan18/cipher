import { test } from "node:test";
import assert from "node:assert/strict";
import type { Bead } from "../../beads/rows.ts";
import { mapX, mapY, passes, ruleWords, sortBeads, value, type Rule } from "../view.ts";

const NOW = 1_800_000_000_000;
const bead = (o: Partial<Bead>): Bead => ({
  mint: "M", symbol: "X", name: "X", icon: null, launchpad: "pump.fun", createdAt: NOW - 60_000, graduatedAt: null,
  priceUsd: 0.00001, capUsd: 10_000, progress: 0.1, holders: 50, liquidityUsd: null, volumeUsd: 5_000,
  buys: 60, sells: 40, window: "5m", topHoldersPct: 20, devPct: 2, devMints: 1, devMigrations: 0, netBuyUsd: 500,
  twitter: null, website: null, telegram: null, feesSol: 1, sniperPct: 3, insiderPct: 4, botPct: null, bundles: 1,
  devFundedAt: null, dexPaid: null, handle: null, checked: true, ...o,
});

test("a filter on a figure Cipher does not know keeps the coin out", () => {
  const r: Rule[] = [{ lane: 0, m: "top", op: "<", v: 25 }];
  assert.equal(passes(bead({ topHoldersPct: 20 }), 0, r, NOW), true);
  assert.equal(passes(bead({ topHoldersPct: 30 }), 0, r, NOW), false);
  assert.equal(passes(bead({ topHoldersPct: null }), 0, r, NOW), false, "unknown is not safe");
});

test("a rule only applies to its own lane", () => {
  const r: Rule[] = [{ lane: 1, m: "mc", op: ">", v: 50_000 }];
  assert.equal(passes(bead({ capUsd: 10_000 }), 0, r, NOW), true);
  assert.equal(passes(bead({ capUsd: 10_000 }), 1, r, NOW), false);
});

test("'has links' needs X, a website or Telegram", () => {
  const r: Rule[] = [{ lane: 0, m: "links" }];
  assert.equal(passes(bead({}), 0, r, NOW), false);
  assert.equal(passes(bead({ telegram: "https://t.me/x" }), 0, r, NOW), true);
});

test("age is in minutes and the curve of a graduated coin is full", () => {
  assert.equal(value(bead({ createdAt: NOW - 5 * 60_000 }), "age", 0, NOW), 5);
  assert.equal(value(bead({ progress: null }), "prog", 2, NOW), 100);
  assert.equal(value(bead({ holders: 0 }), "hold", 0, NOW), null, "zero holders means not counted yet");
});

test("sorting puts unknown figures last, never first", () => {
  const a = bead({ mint: "a", capUsd: null });
  const b = bead({ mint: "b", capUsd: 5_000 });
  const c = bead({ mint: "c", capUsd: 9_000 });
  assert.deepEqual(sortBeads([a, b, c], "mc", 0, NOW).map((x) => x.mint), ["c", "b", "a"]);
});

test("the map: further along is further right, more buying is higher", () => {
  assert.ok(mapX(bead({ progress: 0.5 }), 1) > mapX(bead({ progress: 0.1 }), 0));
  assert.ok(mapX(bead({ capUsd: 150_000 }), 2) > 83);
  assert.ok(mapY(bead({ buys: 90, sells: 10 })) < mapY(bead({ buys: 10, sells: 90 })));
  assert.equal(mapY(bead({ buys: null, sells: null })), 50);
});

test("a rule reads back in plain words", () => {
  assert.equal(ruleWords({ lane: 1, m: "top", op: "<", v: 25 }), "Filling up: Top 10 under 25%");
  assert.equal(ruleWords({ lane: 2, m: "mc", op: ">", v: 50_000 }), "Graduated: Market cap over $50.0K");
});

test("a coin with no price sorts last, however full Jupiter says it is", () => {
  const dead = bead({ mint: "dead", priceUsd: null, progress: 0.99 });
  const real = bead({ mint: "real", progress: 0.6 });
  assert.deepEqual(sortBeads([dead, real], "prog", 1, NOW).map((x) => x.mint), ["real", "dead"]);
});
