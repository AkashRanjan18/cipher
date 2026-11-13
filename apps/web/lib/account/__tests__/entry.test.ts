import { test } from "node:test";
import assert from "node:assert/strict";
import { executionEntry } from "../entry.ts";
import type { Fill } from "../paper.ts";

const MINT = "So11111111111111111111111111111111111111112";
const fill = (side: "buy" | "sell", qty: number, price: number, ts: number): Fill =>
  ({ id: `f${ts}`, ts, mint: MINT, side, qty, price, feeUsd: 0.5, realisedUsd: 0 }) as Fill;

test("entry is the average execution price of the buys, fee not blended in", () => {
  const fills = [fill("buy", 6, 80, 1), fill("buy", 2, 84, 2)];
  assert.equal(executionEntry(fills, MINT), (6 * 80 + 2 * 84) / 8);
});

test("a position reopened after going flat starts its entry again", () => {
  const fills = [fill("buy", 5, 50, 1), fill("sell", 5, 60, 2), fill("buy", 1, 90, 3)];
  assert.equal(executionEntry(fills, MINT), 90);
});

test("a partial sell does not move the entry", () => {
  const fills = [fill("buy", 4, 100, 1), fill("sell", 1, 120, 2)];
  assert.equal(executionEntry(fills, MINT), 100);
});

test("no buy on record is null, not zero", () => {
  assert.equal(executionEntry([], MINT), null);
  assert.equal(executionEntry([fill("buy", 1, 10, 1)], "other"), null);
});
