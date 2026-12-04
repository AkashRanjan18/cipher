import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeLaunches, readBoard, UNCHECKED } from "../launches.ts";
import type { TokenInfo } from "../tokens.ts";

const A = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const B = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const C = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";

const jup = (mint: string, createdAt: string) => ({ mint, symbol: "J", createdAt, icon: "x" }) as unknown as TokenInfo;

test("a launch Jupiter has not listed yet goes on top, marked unchecked", () => {
  const relay = readBoard({ new: [{ mint: A, symbol: "NEW", name: "New", seenAt: Date.parse("2026-12-04T10:00:05Z"), price: { usd: 0.000005, marketCapUsd: 5000 } }] });
  const out = mergeLaunches([jup(B, "2026-12-04T09:59:00Z")], relay);
  assert.deepEqual(out.map((t) => t.mint), [A, B]);
  assert.deepEqual((out[0] as { warnings: string[] }).warnings, [UNCHECKED]);
  assert.equal(out[0].mcap, 5000);
});

test("once Jupiter knows the mint, its row is used and the relay row is dropped", () => {
  const relay = readBoard({ new: [{ mint: B, symbol: "B", name: "B", seenAt: 1, price: null }] });
  const out = mergeLaunches([jup(B, "2026-12-04T09:59:00Z")], relay);
  assert.equal(out.length, 1);
  assert.equal(out[0].icon, "x");
});

test("junk from the relay is not drawn", () => {
  assert.deepEqual(readBoard(null), []);
  assert.deepEqual(readBoard({ new: [{ mint: "not-a-mint", seenAt: 1 }, { mint: C }] }), []);
});
