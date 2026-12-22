import { test } from "node:test";
import assert from "node:assert/strict";
import { STUDIES, STUDY_BY_ID, type Bars } from "../catalog.ts";
import { atr, ema, rsiOf, sma } from "../ta.ts";

/* A deterministic random walk: 600 hourly bars, every field plausible. */
function walk(len = 600): Bars {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const b: Bars = { t: [], o: [], h: [], l: [], c: [], v: [] };
  let price = 100;
  for (let i = 0; i < len; i++) {
    const o = price;
    const c = Math.max(1, o * (1 + (rnd() - 0.5) * 0.04));
    b.t.push(1_790_000_000 + i * 3600);
    b.o.push(o);
    b.c.push(c);
    b.h.push(Math.max(o, c) * (1 + rnd() * 0.01));
    b.l.push(Math.min(o, c) * (1 - rnd() * 0.01));
    b.v.push(1000 + rnd() * 5000);
    price = c;
  }
  return b;
}

const ctx = { barSeconds: 3600, dayOf: (t: number) => Math.floor(t / 86_400) };

test("every indicator runs on real-shaped data and draws something", () => {
  const b = walk();
  for (const def of STUDIES) {
    const outs = def.run(b, def.inputs.map((i) => i.def), ctx);
    assert.ok(outs.length > 0, `${def.id} returned no lines`);
    for (const o of outs) {
      assert.equal(o.values.length, b.c.length, `${def.id}/${o.name} wrong length`);
      const finite = o.values.filter((v) => Number.isFinite(v));
      assert.ok(finite.length > 0, `${def.id}/${o.name} is empty`);
      for (const v of o.values) assert.ok(Number.isFinite(v) || Number.isNaN(v), `${def.id}/${o.name} has ±Infinity`);
    }
  }
});

test("ids are unique and every id resolves", () => {
  assert.equal(new Set(STUDIES.map((s) => s.id)).size, STUDIES.length);
  for (const s of STUDIES) assert.equal(STUDY_BY_ID.get(s.id), s);
});

test("bounded oscillators stay inside their bounds", () => {
  const b = walk();
  const within = (id: string, lo: number, hi: number) => {
    const def = STUDY_BY_ID.get(id)!;
    for (const o of def.run(b, def.inputs.map((i) => i.def), ctx)) {
      for (const v of o.values) if (Number.isFinite(v)) assert.ok(v >= lo - 1e-9 && v <= hi + 1e-9, `${id}/${o.name}=${v}`);
    }
  };
  within("rsi", 0, 100);
  within("stoch", 0, 100);
  within("stochrsi", 0, 100);
  within("willr", -100, 0);
  within("mfi", 0, 100);
  within("aroon", 0, 100);
  within("uo", 0, 100);
  within("chop", 0, 100);
  within("rci", -100, 100);
  within("tsindex", -1, 1);
});

test("building blocks match hand-worked values", () => {
  assert.deepEqual(sma([1, 2, 3, 4], 2).slice(1), [1.5, 2.5, 3.5]);
  // EMA seeded with the SMA of the first 3, then alpha = 0.5
  assert.deepEqual(ema([1, 2, 3, 5], 3).slice(2), [2, 3.5]);
  // A series that only rises has RSI 100
  assert.equal(rsiOf([1, 2, 3, 4, 5, 6], 3).at(-1), 100);
  // Constant bars of range 2 have ATR 2
  const h = [3, 3, 3, 3];
  const l = [1, 1, 1, 1];
  const c = [2, 2, 2, 2];
  assert.equal(atr(h, l, c, 2).at(-1), 2);
});

test("pivots follow the textbook formula from the previous day", () => {
  const def = STUDY_BY_ID.get("pivots")!;
  // Day 0: H 12, L 8, C 10 -> P 10, R1 12, S1 8. Day 1 reads them.
  const b: Bars = { t: [0, 3600, 86_400], o: [10, 10, 10], h: [12, 11, 10], l: [9, 8, 10], c: [11, 10, 10], v: [1, 1, 1] };
  const out = Object.fromEntries(def.run(b, [], ctx).map((o) => [o.name, o.values[2]]));
  assert.equal(out.P, 10);
  assert.equal(out.R1, 12);
  assert.equal(out.S1, 8);
});
