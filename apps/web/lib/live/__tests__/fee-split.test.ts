import { test } from "node:test";
import assert from "node:assert/strict";
import { feeSplit } from "../fee-split.ts";

test("with cipher's referral on the order, Jupiter keeps a fifth and cipher four fifths", () => {
  const s = feeSplit(0.19, true);
  assert.ok(Math.abs(s.cipher - 0.152) < 1e-12);
  assert.ok(Math.abs(s.jupiter - 0.038) < 1e-12);
});

test("without it the whole fee is Jupiter's and cipher earned nothing", () => {
  assert.deepEqual(feeSplit(0.02, false), { cipher: 0, jupiter: 0.02 });
});

test("no fee, no split", () => {
  assert.deepEqual(feeSplit(0, true), { cipher: 0, jupiter: 0 });
});
