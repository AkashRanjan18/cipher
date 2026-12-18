import { test } from "node:test";
import assert from "node:assert/strict";
import { Pulse, pumpProgress, inStretch, CURVE, MEMORY_MS, type Raw, type Sources } from "../src/pulse.ts";

const NOW = Date.parse("2026-12-18T12:00:00Z");
const coin = (id: string, over: Raw = {}): Raw => ({
  id, symbol: id.toUpperCase(), launchpad: "pump.fun", fdv: 18_000, mcap: 18_000, usdPrice: 0.000018,
  fees: 3, createdAt: "2026-12-17T12:00:00Z", audit: { topHoldersPercentage: 20, sniperPct: 2 }, ...over,
});

function fake(board: Record<string, Raw[]>, search: Record<string, Raw> = {}) {
  const calls: string[][] = [];
  const src: Sources = {
    async board() {
      const out: Record<string, { pools: { baseAsset: Raw; bondingCurve: number }[] }> = {};
      for (const [k, v] of Object.entries(board)) out[k] = { pools: v.map((b) => ({ baseAsset: b, bondingCurve: 80 })) };
      return out;
    },
    async search(mints) {
      calls.push(mints);
      return mints.flatMap((m) => (search[m] ? [search[m]] : []));
    },
  };
  return { src, calls };
}

test("the board's three columns are served, hidden launchpads left out", async () => {
  const { src } = fake({
    recent: [coin("n1", { fdv: 2_000 })],
    aboutToGraduate: [coin("s1"), coin("dbc", { launchpad: "met-dbc" })],
    graduated: [coin("g1", { graduatedAt: "2026-12-18T11:00:00Z", fdv: 40_000 })],
  });
  const p = new Pulse(src);
  await p.refresh(NOW);
  const s = p.snapshot(NOW);
  assert.deepEqual(s.fresh.map((i) => i.baseAsset.id), ["n1"]);
  assert.deepEqual(s.stretch.map((i) => i.baseAsset.id), ["s1"]);
  assert.deepEqual(s.migrated.map((i) => i.baseAsset.id), ["g1"]);
  assert.equal(s.migrated[0].bondingCurve, 100);
});

test("a coin that left Jupiter's day-long list stays in Final Stretch while it still qualifies", async () => {
  const board: Record<string, Raw[]> = { aboutToGraduate: [coin("old")] };
  const { src, calls } = fake(board, {
    /* The search has no fees: the remembered 3 SOL stands. */
    old: coin("old", { fees: undefined, fdv: 19_000, usdPrice: 0.000019, audit: { topHoldersPercentage: 25 } }),
  });
  const p = new Pulse(src);
  await p.refresh(NOW);
  board.aboutToGraduate = [];
  await p.refresh(NOW + 1000);
  await p.recheck(NOW + 1000, 57);
  assert.deepEqual(calls, [["old"]]);
  const s = p.snapshot(NOW + 1000);
  assert.deepEqual(s.stretch.map((i) => i.baseAsset.id), ["old"]);
  assert.equal(s.stretch[0].baseAsset.fees, 3, "fees are a floor, kept from the board");
  assert.equal((s.stretch[0].baseAsset.audit as Raw).sniperPct, 2, "the board's audit is kept");
  assert.equal((s.stretch[0].baseAsset.audit as Raw).topHoldersPercentage, 25, "the newer figure wins");
  assert.ok(s.stretch[0].bondingCurve! > 0 && s.stretch[0].bondingCurve! < 100);
});

test("a remembered coin leaves when it graduates, dies, or turns seven days old", async () => {
  const board: Record<string, Raw[]> = { aboutToGraduate: [coin("grad"), coin("dead"), coin("aged"), coin("dip")] };
  const { src } = fake(board, {
    grad: coin("grad", { graduatedAt: "2026-12-18T11:59:00Z" }),
    dead: coin("dead", { fdv: 900 }),
    aged: coin("aged", { createdAt: new Date(NOW - MEMORY_MS - 1).toISOString() }),
    dip: coin("dip", { fdv: 9_000 }),
  });
  const p = new Pulse(src);
  await p.refresh(NOW);
  board.aboutToGraduate = [];
  await p.refresh(NOW);
  await p.recheck(NOW, 57);
  assert.equal(p.remembered, 1, "only the dip is remembered: it may climb back");
  assert.equal(p.snapshot(NOW).stretch.length, 0, "and it is not shown while under $15K");
});

test("the rule: on the curve, $15K, 1 SOL of fees, under seven days, shown launchpad", () => {
  assert.ok(inStretch(coin("a"), NOW));
  assert.ok(!inStretch(coin("a", { fees: 0.5 }), NOW));
  assert.ok(!inStretch(coin("a", { fdv: 14_000 }), NOW));
  assert.ok(!inStretch(coin("a", { graduatedAt: "x" }), NOW));
  assert.ok(!inStretch(coin("a", { launchpad: "raydium-launchlab" }), NOW));
});

test("a restart keeps the memory", async () => {
  const { src } = fake({ aboutToGraduate: [coin("k")] });
  const p = new Pulse(src);
  await p.refresh(NOW);
  const q = new Pulse(fake({}).src);
  assert.equal(q.load(JSON.parse(JSON.stringify(p.dump())), NOW), 1);
  assert.deepEqual(q.snapshot(NOW).stretch.map((i) => i.baseAsset.id), ["k"]);
});

test("Pump.fun progress from price matches the web's formula at the ends", () => {
  /* Launch price: 30 SOL / 1,073,000,191 tokens at SOL $60. */
  assert.ok(pumpProgress((30 / 1_073_000_191) * 60, 60)! < 0.1);
  assert.equal(pumpProgress(1, 60), 100);
});

test("a re-read that carries the pool's own curve figure uses it, and does not leak the field", async () => {
  const board: Record<string, Raw[]> = { aboutToGraduate: [coin("c")] };
  const { src } = fake(board, { c: coin("c", { [CURVE]: 61.5 }) });
  const p = new Pulse(src);
  await p.refresh(NOW);
  board.aboutToGraduate = [];
  await p.refresh(NOW);
  await p.recheck(NOW, 57);
  const it = p.snapshot(NOW).stretch[0];
  assert.equal(it.bondingCurve, 61.5);
  assert.equal(CURVE in it.baseAsset, false);
});
