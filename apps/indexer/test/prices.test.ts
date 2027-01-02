import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeCurve } from "../src/curve.ts";
import { LivePrices } from "../src/live-prices.ts";
import { parse } from "../src/launches.ts";
import type { Watcher } from "../src/helius.ts";

/* Builds a curve account the way Pump.fun lays it out. */
function curve(vTok: number, vSol: number, realSol: number, complete = false): Uint8Array {
  const b = new Uint8Array(150);
  const v = new DataView(b.buffer);
  v.setBigUint64(8, BigInt(Math.round(vTok * 1e6)), true);
  v.setBigUint64(16, BigInt(Math.round(vSol * 1e9)), true);
  v.setBigUint64(32, BigInt(Math.round(realSol * 1e9)), true);
  v.setBigUint64(40, 1_000_000_000_000_000n, true);
  b[48] = complete ? 1 : 0;
  return b;
}

test("the curve's price is its SOL over its tokens, as on the live account", () => {
  /* The real account read on 2 Dec 2026. */
  const s = decodeCurve(curve(678775084.403536, 47.423661747, 17.423661747))!;
  assert.ok(Math.abs(s.priceSol - 47.423661747 / 678775084.403536) < 1e-18);
  assert.ok(Math.abs(s.marketCapSol - 69.866) < 0.001);
  assert.equal(s.realSol, 17.423661747);
  assert.equal(s.complete, false);
});

test("a short or empty account is not a price", () => {
  assert.equal(decodeCurve(new Uint8Array(20)), null);
  assert.equal(decodeCurve(curve(0, 30, 0)), null);
});

function fakeWatcher() {
  const set = new Set<string>();
  const w: Watcher = {
    watch: (a) => void set.add(a),
    unwatch: (a) => void set.delete(a),
    get watching() { return set.size; },
    bytes: 0,
    lastHeard: 0,
    healthy: true,
    redials: 0,
    close() {},
  };
  return { w, set };
}

const CREATE = {
  signature: "s", mint: "MINT", traderPublicKey: "T", txType: "create", initialBuy: 1, solAmount: 0.05,
  bondingCurveKey: "CURVE", vTokensInBondingCurve: 1071236647.566897, vSolInBondingCurve: 30.049382714,
  marketCapSol: 28.05, name: "N", symbol: "S", uri: "", pool: "pump",
};

test("a launch is priced at once, then follows its curve, and never goes backwards in time", () => {
  const { w, set } = fakeWatcher();
  const p = new LivePrices(w);
  p.apply(parse(CREATE)!);
  assert.ok(set.has("CURVE"));
  assert.ok(Math.abs(p.get("MINT")!.marketCapSol - 28.05) < 0.01);

  p.onCurve("CURVE", curve(700_000_000, 46, 16), 200);
  assert.ok(Math.abs(p.get("MINT")!.priceSol - 46 / 700_000_000) < 1e-15);
  p.onCurve("CURVE", curve(900_000_000, 35, 5), 199); // an older slot arriving late
  assert.equal(p.get("MINT")!.slot, 200);
  assert.equal(p.get("MINT")!.updates, 1);
});

test("a sold-out curve or a graduation stops the watch; falling off the board forgets it", () => {
  const { w, set } = fakeWatcher();
  const p = new LivePrices(w);
  p.apply(parse(CREATE)!);
  p.onCurve("CURVE", curve(300_000_000, 115, 85, true), 300);
  assert.equal(set.size, 0);
  assert.equal(p.get("MINT")!.complete, true); // last price kept

  p.apply(parse({ ...CREATE, mint: "M2", bondingCurveKey: "C2" })!);
  p.apply(parse({ ...CREATE, mint: "M3", bondingCurveKey: "C3" })!);
  p.keep(["M3"]);
  assert.deepEqual([...set], ["C3"]);
  assert.equal(p.get("M2"), undefined);
});

test("each curve update is read as the trade it is: SOL in is a buy, SOL out a sell", () => {
  const { w } = fakeWatcher();
  const p = new LivePrices(w);
  p.apply(parse(CREATE)!);
  /* The launch message's zero is a placeholder, so the first update sets the
     line and is not counted as a trade of the whole curve. */
  const first = p.onCurve("CURVE", curve(1_000_000_000, 32, 2), 10)!;
  assert.equal(first.trade, undefined);
  const buy = p.onCurve("CURVE", curve(990_000_000, 32.5, 2.5), 11)!;
  assert.deepEqual(buy.trade, { side: "buy", sol: 0.5 });
  const sell = p.onCurve("CURVE", curve(995_000_000, 32.2, 2.2), 12)!;
  assert.equal(sell.trade!.side, "sell");
  assert.ok(Math.abs(sell.trade!.sol - 0.3) < 1e-9);
  /* No SOL moved: no trade. */
  assert.equal(p.onCurve("CURVE", curve(995_000_000, 32.2, 2.2), 13)!.trade, undefined);
  /* Real SOL moved but virtual SOL did not keep step: a misread, not a trade. */
  assert.equal(p.onCurve("CURVE", curve(995_000_000, 32.2, 226), 14)!.trade, undefined);
});
