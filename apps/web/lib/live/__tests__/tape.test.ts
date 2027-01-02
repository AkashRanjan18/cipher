import { test } from "node:test";
import assert from "node:assert/strict";
import { KEEP_MS, keepLive, liveRows, mergeTape } from "../tape.ts";

const gt = (ts: number, side: "buy" | "sell", usd: number) => ({ ts, side, usd, wallet: "W", tx: `tx${ts}` });

test("a relay trade shows at once and gives way to GeckoTerminal's copy of it", () => {
  const live = liveRows({ m: "M", usd: 150, sol: 1, slot: 9, b: 1, bv: 2 }, 10_000); // $300 buy
  assert.equal(live.length, 1);
  assert.equal(mergeTape([gt(1_000, "sell", 50)], live, 10_000)[0], live[0]);
  /* GeckoTerminal lists it, stamped a second earlier, $290. */
  const merged = mergeTape([gt(9_000, "buy", 290), gt(1_000, "sell", 50)], live, 12_000);
  assert.equal(merged.length, 2);
  assert.equal((merged[0] as { tx?: string }).tx, "tx9000");
});

test("a different trade does not confirm it: wrong side, far off in size, or long before", () => {
  const live = liveRows({ m: "M", usd: 150, sol: 1, b: 1, bv: 2 }, 10_000);
  for (const t of [gt(9_500, "sell", 300), gt(9_500, "buy", 100), gt(1_000, "buy", 300)]) {
    assert.equal(mergeTape([t], live, 11_000).length, 2);
  }
});

test("one GeckoTerminal trade confirms one live row, not two", () => {
  const a = liveRows({ m: "M", usd: 150, sol: 1, slot: 1, b: 1, bv: 2 }, 10_000);
  const b = liveRows({ m: "M", usd: 150, sol: 1, slot: 2, b: 1, bv: 2 }, 10_400);
  assert.equal(mergeTape([gt(10_000, "buy", 300)], [...b, ...a], 11_000).length, 2);
});

test("an unconfirmed live row leaves after KEEP_MS; both sides of a slot are two rows", () => {
  const rows = liveRows({ m: "M", usd: 150, sol: 1, slot: 3, b: 1, bv: 1, s: 1, sv: 1 }, 0);
  assert.equal(rows.length, 2);
  assert.equal(mergeTape([], rows, KEEP_MS + 1).length, 0);
  assert.equal(keepLive(rows, [], KEEP_MS + 1).length, 0);
});

test("two rows from the same slot never share a key", () => {
  const a = liveRows({ m: "M", usd: 150, sol: 1, slot: 7, b: 1, bv: 1 }, 0);
  const b = liveRows({ m: "M", usd: 150, sol: 1, slot: 7, b: 1, bv: 1 }, 0);
  assert.notEqual(a[0].live, b[0].live);
});
