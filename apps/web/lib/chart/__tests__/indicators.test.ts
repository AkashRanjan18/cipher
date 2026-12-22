import { test } from "node:test";
import assert from "node:assert/strict";
import { sma, ema, bollinger, vwap, rsi, macd, heikinAshi } from "../indicators.ts";
import { barStart } from "../../market/intervals.ts";
import type { Candle } from "../../market/types.ts";

const bar = (time: number, close: number, extra: Partial<Candle> = {}): Candle => ({
  time,
  open: close,
  high: close,
  low: close,
  close,
  volume: 0,
  ...extra,
});
const series = (closes: number[]) => closes.map((c, i) => bar(i * 60, c));

test("sma starts on the bar where it is defined, never padded", () => {
  const out = sma(series([1, 2, 3, 4, 5]), 3);
  assert.deepEqual(out, [
    { time: 120, value: 2 },
    { time: 180, value: 3 },
    { time: 240, value: 4 },
  ]);
});

test("ema is seeded with the simple average, then smooths", () => {
  const out = ema(series([1, 2, 3, 4]), 3);
  assert.equal(out[0].time, 120);
  assert.equal(out[0].value, 2);
  // k = 0.5: 4 * 0.5 + 2 * 0.5
  assert.equal(out[1].value, 3);
});

test("bollinger bands collapse on a flat series and widen on a moving one", () => {
  const flat = bollinger(series([5, 5, 5]), 3);
  assert.equal(flat.upper[0].value, 5);
  assert.equal(flat.lower[0].value, 5);
  const moving = bollinger(series([1, 2, 3]), 3, 2);
  // population sd of 1,2,3 is sqrt(2/3)
  assert.ok(Math.abs(moving.upper[0].value - (2 + 2 * Math.sqrt(2 / 3))) < 1e-12);
});

test("vwap from DOLLAR volume equals the coin-weighted textbook figure", () => {
  // Bar A: 10 coins at $2 = $20. Bar B: 10 coins at $4 = $40.
  // Coin-weighted: (2*10 + 4*10) / 20 = 3.
  const bars = [bar(0, 2, { volume: 20 }), bar(60, 4, { volume: 40 })];
  const out = vwap(bars, () => 0);
  assert.equal(out[1].value, 3);
});

test("vwap restarts at the day boundary it is given", () => {
  const bars = [bar(0, 2, { volume: 20 }), bar(86_400, 10, { volume: 10 })];
  const out = vwap(bars, (t) => Math.floor(t / 86_400));
  assert.equal(out[1].value, 10);
});

test("rsi is 100 on a series that only rises and 50 on a flat one", () => {
  assert.equal(rsi(series([1, 2, 3, 4, 5, 6]), 3).at(-1)!.value, 100);
  assert.equal(rsi(series([3, 3, 3, 3, 3]), 3).at(-1)!.value, 50);
});

test("macd histogram is the line minus its signal", () => {
  const closes = Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i / 4) * 10);
  const out = macd(series(closes));
  const last = out.hist.at(-1)!;
  const line = out.macd.at(-1)!.value;
  const sig = out.signal.at(-1)!.value;
  assert.ok(Math.abs(last.value - (line - sig)) < 1e-12);
  // 26 bars to the first line value, 9 more to the first signal.
  assert.equal(out.macd[0].time, 25 * 60);
  assert.equal(out.signal[0].time, 33 * 60);
});

test("heikin ashi: close is the bar's average, open the midpoint of the last HA bar", () => {
  const out = heikinAshi([
    { time: 0, open: 10, high: 14, low: 8, close: 12, volume: 0 },
    { time: 60, open: 12, high: 16, low: 11, close: 15, volume: 0 },
  ]);
  assert.equal(out[0].close, 11);
  assert.equal(out[1].open, (out[0].open + out[0].close) / 2);
  assert.equal(out[1].close, (12 + 16 + 11 + 15) / 4);
});

test("weeks start on Monday and months on the 1st", () => {
  // Wed 2026-12-23 12:00 UTC -> Mon 2026-12-21 00:00 UTC
  assert.equal(barStart(Date.UTC(2026, 11, 23, 12) / 1000, "1w"), Date.UTC(2026, 11, 21) / 1000);
  assert.equal(barStart(Date.UTC(2026, 11, 23, 12) / 1000, "1M"), Date.UTC(2026, 11, 1) / 1000);
  assert.equal(barStart(125, "5s"), 125);
  assert.equal(barStart(129, "5s"), 125);
});
