import { test } from "node:test";
import assert from "node:assert/strict";
import { thesisRows } from "../thesis.ts";
import type { PublicTrade } from "../profiles.ts";

const t = (p: Partial<PublicTrade> & Pick<PublicTrade, "handle" | "side" | "ts">): PublicTrade => ({
  id: `${p.handle}-${p.ts}`,
  mint: "M",
  price: 1,
  qty: 100,
  valueUsd: 100,
  realisedUsd: null,
  realisedPct: null,
  sentence: null,
  source: "sana",
  displayName: null,
  receipt: null,
  ...p,
});

test("average cost: a sale leaves the average where it was", () => {
  const [row] = thesisRows([
    t({ handle: "bob", side: "buy", ts: 1, qty: 100, price: 1 }),
    t({ handle: "bob", side: "buy", ts: 2, qty: 100, price: 3 }),
    t({ handle: "bob", side: "sell", ts: 3, qty: 50, price: 4, realisedUsd: 100 }),
  ]);
  assert.equal(row.held, 150);
  assert.equal(row.avgEntry, 2);
  assert.equal(row.realisedUsd, 100);
});

test("hidden amounts give nulls, never zeros", () => {
  const [row] = thesisRows([t({ handle: "amy", side: "buy", ts: 1, qty: null, valueUsd: null })]);
  assert.equal(row.held, null);
  assert.equal(row.avgEntry, null);
  assert.equal(row.realisedUsd, null);
});

test("flat after selling everything: no entry, and newest traders first", () => {
  const rows = thesisRows([
    t({ handle: "bob", side: "buy", ts: 1, sentence: "buy $100 of M" }),
    t({ handle: "bob", side: "sell", ts: 2, realisedUsd: 5 }),
    t({ handle: "cat", side: "buy", ts: 3 }),
  ]);
  assert.deepEqual(rows.map((r) => r.handle), ["cat", "bob"]);
  assert.equal(rows[1].held, 0);
  assert.equal(rows[1].avgEntry, null);
  assert.equal(rows[1].sentence, "buy $100 of M", "the newest sentence that exists");
});

test("a sale bigger than the known holding clamps at zero", () => {
  const [row] = thesisRows([
    t({ handle: "bob", side: "buy", ts: 1, qty: 10 }),
    t({ handle: "bob", side: "sell", ts: 2, qty: 50 }),
  ]);
  assert.equal(row.held, 0);
});
