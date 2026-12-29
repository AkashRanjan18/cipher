import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeBoard, sliceBody, SLICES, type Answer } from "../board.ts";

const NOW = 1_800_000_000_000;
const coin = (id: string, extra: Record<string, unknown> = {}) => ({
  baseAsset: { id, symbol: id.toUpperCase(), name: id, decimals: 6, usdPrice: 0.00001, mcap: 9_000, fdv: 9_000, holderCount: 40, liquidity: 0, launchpad: "pump.fun", createdAt: new Date(NOW - 60_000).toISOString(), ...extra },
  bondingCurve: 40,
});

test("every slice asks all three lists for the same market-cap band", () => {
  assert.deepEqual(sliceBody([3_000, 4_000]), {
    recent: { minMcap: 3_000, maxMcap: 4_000 },
    aboutToGraduate: { minMcap: 3_000, maxMcap: 4_000 },
    graduated: { minMcap: 3_000, maxMcap: 4_000 },
  });
  /* The slices leave no gap: each starts where the last ended. */
  for (let i = 1; i < SLICES.length; i++) assert.equal(SLICES[i]![0], SLICES[i - 1]![1]);
});

test("answers from many slices merge, and a coin is never shown twice", () => {
  const a: Answer = { recent: { pools: [coin("a"), coin("b")] }, aboutToGraduate: { pools: [coin("b")] } };
  const b: Answer = { recent: { pools: [coin("c")] }, graduated: { pools: [coin("b")] } };
  const m = mergeBoard([a, b], NOW);
  assert.deepEqual(m.fresh.map((x) => x.mint).sort(), ["a", "c"]);
  assert.deepEqual(m.stretch.map((x) => x.mint), []);
  assert.deepEqual(m.migrated.map((x) => x.mint), ["b"], "the furthest-along list wins");
  assert.equal(m.migrated[0]!.progress, 1);
});
