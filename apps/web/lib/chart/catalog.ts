import {
  atr,
  barsSince,
  change,
  correlation,
  cum,
  ema,
  highest,
  linreg,
  linregSlope,
  lowest,
  map2,
  map3,
  meanDev,
  percentRank,
  rma,
  roc,
  rsiOf,
  shift,
  sma,
  stdev,
  sum,
  swma,
  trueRange,
  weighted,
  wma,
  type Series,
} from "./ta.ts";

/**
 * EVERY INDICATOR CIPHER CAN DRAW (22 Dec 2026, "give me all the indicators
 * possible").
 *
 * TradingView's list, less the ones that need something a single coin's
 * candles do not have: Advance/Decline (a whole market's breadth),
 * Correlation, Ratio and Spread (a second symbol), Volatility Index (options
 * prices), and the volume profiles (a histogram drawn sideways across the
 * price axis, which is a different kind of drawing). Everything here is
 * computed from this coin's own open, high, low, close and volume.
 *
 * Defaults are TradingView's, so a line lands where a trader expects it.
 * VOLUME IS IN DOLLARS on cipher (see terminal.tsx), so the volume-based
 * indicators read in dollars too; their shape is identical, the units differ.
 */

export interface Bars {
  t: number[];
  o: Series;
  h: Series;
  l: Series;
  c: Series;
  v: Series;
}

export interface Ctx {
  /** Seconds per bar, for annualising volatility and choosing pivot periods. */
  barSeconds: number;
  /** Bar time → its day, in the chart's own clock. */
  dayOf: (t: number) => number;
}

export interface Out {
  name: string;
  values: Series;
  kind?: "line" | "hist" | "points";
  color?: string;
  /** Per-bar colours, for histograms and two-tone lines. */
  colors?: (string | null)[];
  width?: 1 | 2;
  dashed?: boolean;
  /** Drawn as a staircase: levels that hold for a period, like pivots. */
  steps?: boolean;
  /** No value label on the axis: the number means nothing (Chop Zone draws only colour). */
  quiet?: boolean;
}

export interface Input {
  name: string;
  def: number;
  min?: number;
  step?: number;
}

export type Group = "Moving averages" | "Trend" | "Momentum" | "Volatility" | "Volume" | "Levels & price";

export const GROUPS: Group[] = ["Moving averages", "Trend", "Momentum", "Volatility", "Volume", "Levels & price"];

export interface StudyDef {
  id: string;
  name: string;
  group: Group;
  /** On the candles, or in a pane of its own below them. */
  pane: "price" | "own";
  inputs: Input[];
  /** Dashed guide lines in its pane, like RSI's 70 and 30. */
  levels?: number[];
  run: (b: Bars, p: number[], ctx: Ctx) => Out[];
}

/* Distinct, muted, never the up/down colours, which mean a direction. */
const BLUE = "#4fa3ff";
const ORANGE = "#f08c3c";
const VIOLET = "#b38cff";
const GOLD = "#d9a441";
const PINK = "#e57aa8";
const TEAL = "#5ccfc0";
const GREY = "#7f8aa3";
const UP = "rgba(33,201,94,0.6)";
const DOWN = "rgba(255,98,46,0.6)";
const UP_LINE = "#21c95e";
const DOWN_LINE = "#ff622e";

const hl2 = (b: Bars) => map2(b.h, b.l, (h, l) => (h + l) / 2);
const hlc3 = (b: Bars) => map3(b.h, b.l, b.c, (h, l, c) => (h + l + c) / 3);
const ohlc4 = (b: Bars) => b.o.map((o, i) => (o + b.h[i] + b.l[i] + b.c[i]) / 4);
const line = (name: string, values: Series, color: string, extra: Partial<Out> = {}): Out => ({ name, values, color, ...extra });
const hist = (name: string, values: Series, extra: Partial<Out> = {}): Out => ({
  name,
  values,
  kind: "hist",
  colors: values.map((v) => (v >= 0 ? UP : DOWN)),
  ...extra,
});
const n = (v: number) => Math.max(1, Math.round(v));

/* ── moving averages ─────────────────────────────────────────────────────── */

function kama(src: Series, len: number, fast: number, slow: number): Series {
  const out = src.map(() => NaN);
  const fa = 2 / (fast + 1);
  const sa = 2 / (slow + 1);
  for (let i = len; i < src.length; i++) {
    const dir = Math.abs(src[i] - src[i - len]);
    let vol = 0;
    for (let j = i - len + 1; j <= i; j++) vol += Math.abs(src[j] - src[j - 1]);
    const er = vol ? dir / vol : 0;
    const sc = (er * (fa - sa) + sa) ** 2;
    const prev = Number.isFinite(out[i - 1]) ? out[i - 1] : src[i - 1];
    out[i] = prev + sc * (src[i] - prev);
  }
  return out;
}

function alma(src: Series, len: number, offset: number, sigma: number): Series {
  const m = offset * (len - 1);
  const s = len / sigma;
  const w = Array.from({ length: len }, (_, k) => Math.exp(-((k - m) ** 2) / (2 * s * s)));
  return weighted(src, w);
}

function hamming(src: Series, len: number): Series {
  const w = Array.from({ length: len }, (_, k) => (len === 1 ? 1 : 0.54 - 0.46 * Math.cos((2 * Math.PI * k) / (len - 1))));
  return weighted(src, w);
}

function hma(src: Series, len: number): Series {
  const half = wma(src, n(len / 2));
  const fullW = wma(src, len);
  return wma(map2(half, fullW, (a, b) => 2 * a - b), n(Math.sqrt(len)));
}

function mcginley(src: Series, len: number): Series {
  const seed = ema(src, len);
  const out = src.map(() => NaN);
  for (let i = 0; i < src.length; i++) {
    const prev = out[i - 1];
    if (!Number.isFinite(prev)) {
      out[i] = seed[i];
      continue;
    }
    out[i] = prev + (src[i] - prev) / (len * (src[i] / prev) ** 4);
  }
  return out;
}

const vwma = (b: Bars, len: number) =>
  map2(sma(map2(b.c, b.v, (c, v) => c * v), len), sma(b.v, len), (a, d) => (d ? a / d : NaN));

/* ── trend ───────────────────────────────────────────────────────────────── */

function supertrend(b: Bars, len: number, mult: number): { line: Series; dir: number[] } {
  const a = atr(b.h, b.l, b.c, len);
  const mid = hl2(b);
  const lineOut = b.c.map(() => NaN);
  const dir = b.c.map(() => 1);
  let upper = NaN;
  let lower = NaN;
  for (let i = 0; i < b.c.length; i++) {
    if (!Number.isFinite(a[i])) continue;
    const bu = mid[i] + mult * a[i];
    const bl = mid[i] - mult * a[i];
    const pc = b.c[i - 1];
    lower = Number.isFinite(lower) && (bl > lower || pc < lower) ? bl : Number.isFinite(lower) ? lower : bl;
    upper = Number.isFinite(upper) && (bu < upper || pc > upper) ? bu : Number.isFinite(upper) ? upper : bu;
    const prevDir = i > 0 ? dir[i - 1] : 1;
    const prevLine = lineOut[i - 1];
    let d = prevDir;
    if (!Number.isFinite(prevLine)) d = 1;
    else if (prevDir === 1 && b.c[i] < lower) d = -1;
    else if (prevDir === -1 && b.c[i] > upper) d = 1;
    dir[i] = d;
    lineOut[i] = d === 1 ? lower : upper;
  }
  return { line: lineOut, dir };
}

function psar(b: Bars, start: number, inc: number, max: number): Series {
  const out = b.c.map(() => NaN);
  if (b.c.length < 2) return out;
  let up = b.c[1] >= b.c[0];
  let af = start;
  let ep = up ? b.h[0] : b.l[0];
  let sar = up ? b.l[0] : b.h[0];
  for (let i = 1; i < b.c.length; i++) {
    sar = sar + af * (ep - sar);
    if (up) {
      sar = Math.min(sar, b.l[i - 1], i > 1 ? b.l[i - 2] : b.l[i - 1]);
      if (b.l[i] < sar) {
        up = false;
        sar = ep;
        ep = b.l[i];
        af = start;
      } else if (b.h[i] > ep) {
        ep = b.h[i];
        af = Math.min(af + inc, max);
      }
    } else {
      sar = Math.max(sar, b.h[i - 1], i > 1 ? b.h[i - 2] : b.h[i - 1]);
      if (b.h[i] > sar) {
        up = true;
        sar = ep;
        ep = b.h[i];
        af = start;
      } else if (b.l[i] < ep) {
        ep = b.l[i];
        af = Math.min(af + inc, max);
      }
    }
    out[i] = sar;
  }
  return out;
}

function dmi(b: Bars, len: number, smooth: number) {
  const up = change(b.h);
  const dn = change(b.l).map((d) => -d);
  const plusDM = up.map((u, i) => (u > dn[i] && u > 0 ? u : 0));
  const minusDM = dn.map((d, i) => (d > up[i] && d > 0 ? d : 0));
  const tr = rma(trueRange(b.h, b.l, b.c), len);
  const plus = map2(rma(plusDM, len), tr, (a, t) => (t ? (100 * a) / t : NaN));
  const minus = map2(rma(minusDM, len), tr, (a, t) => (t ? (100 * a) / t : NaN));
  const dx = map2(plus, minus, (p, m) => (p + m ? (100 * Math.abs(p - m)) / (p + m) : 0));
  return { plus, minus, adx: rma(dx, smooth) };
}

function zigzag(b: Bars, deviation: number, depth: number): Series {
  const out = b.c.map(() => NaN);
  let pivot = 0;
  let trend = 0;
  for (let i = 1; i < b.c.length; i++) {
    const hiMove = ((b.h[i] - b.l[pivot]) / b.l[pivot]) * 100;
    const loMove = ((b.h[pivot] - b.l[i]) / b.h[pivot]) * 100;
    if (trend >= 0) {
      if (b.h[i] >= b.h[pivot] && trend === 1) pivot = i;
      else if (loMove >= deviation && i - pivot >= depth / 2) {
        out[pivot] = b.h[pivot];
        trend = -1;
        pivot = i;
      } else if (trend === 0 && hiMove >= deviation) {
        out[pivot] = b.l[pivot];
        trend = 1;
        pivot = i;
      }
    } else {
      if (b.l[i] <= b.l[pivot]) pivot = i;
      else if (hiMove >= deviation && i - pivot >= depth / 2) {
        out[pivot] = b.l[pivot];
        trend = 1;
        pivot = i;
      }
    }
  }
  if (b.c.length) out[pivot] = trend === -1 ? b.l[pivot] : b.h[pivot];
  return out;
}

/* ── momentum ────────────────────────────────────────────────────────────── */

function stoch(b: Bars, src: Series, hi: Series, lo: Series, len: number): Series {
  return map3(src, highest(hi, len), lowest(lo, len), (c, h, l) => (h - l ? (100 * (c - l)) / (h - l) : 50));
}

function tsi(src: Series, long: number, short: number): Series {
  const pc = change(src);
  const num = ema(ema(pc, long), short);
  const den = ema(ema(pc.map(Math.abs), long), short);
  return map2(num, den, (a, d) => (d ? (100 * a) / d : 0));
}

function streak(c: Series): Series {
  const out: number[] = [0];
  for (let i = 1; i < c.length; i++) {
    const p = out[i - 1];
    out.push(c[i] > c[i - 1] ? (p > 0 ? p + 1 : 1) : c[i] < c[i - 1] ? (p < 0 ? p - 1 : -1) : 0);
  }
  return out;
}

function fisher(b: Bars, len: number): { fish: Series; trig: Series } {
  const mid = hl2(b);
  const hi = highest(mid, len);
  const lo = lowest(mid, len);
  const fish = mid.map(() => NaN);
  let val = 0;
  let prev = 0;
  for (let i = 0; i < mid.length; i++) {
    if (!Number.isFinite(hi[i])) continue;
    const r = hi[i] - lo[i] ? (mid[i] - lo[i]) / (hi[i] - lo[i]) - 0.5 : 0;
    val = Math.max(-0.999, Math.min(0.999, 0.66 * r + 0.67 * val));
    prev = 0.5 * Math.log((1 + val) / (1 - val)) + 0.5 * (Number.isFinite(prev) ? prev : 0);
    fish[i] = prev;
  }
  return { fish, trig: shift(fish, 1) };
}

function rci(src: Series, len: number): Series {
  const out = src.map(() => NaN);
  for (let i = len - 1; i < src.length; i++) {
    const win = src.slice(i - len + 1, i + 1);
    const order = win.map((v, k) => ({ v, k })).sort((a, b) => b.v - a.v);
    let d = 0;
    order.forEach((o, rank) => {
      const timeRank = len - o.k; // newest = 1
      d += (timeRank - (rank + 1)) ** 2;
    });
    out[i] = (1 - (6 * d) / (len * (len * len - 1))) * 100;
  }
  return out;
}

function swingIndex(b: Bars, limit: number): Series {
  const out = b.c.map(() => NaN);
  for (let i = 1; i < b.c.length; i++) {
    const C = b.c[i];
    const Cy = b.c[i - 1];
    const O = b.o[i];
    const Oy = b.o[i - 1];
    const H = b.h[i];
    const L = b.l[i];
    const K = Math.max(Math.abs(H - Cy), Math.abs(L - Cy));
    const a = Math.abs(H - Cy);
    const bb = Math.abs(L - Cy);
    const cc = H - L;
    const d = Math.abs(Cy - Oy);
    const R = a >= bb && a >= cc ? a - 0.5 * bb + 0.25 * d : bb >= a && bb >= cc ? bb - 0.5 * a + 0.25 * d : cc + 0.25 * d;
    out[i] = R && limit ? 50 * ((C - Cy + 0.5 * (C - O) + 0.25 * (Cy - Oy)) / R) * (K / limit) : 0;
  }
  return cum(out);
}

/* ── volatility ──────────────────────────────────────────────────────────── */

const logRet = (c: Series) => c.map((v, i) => (i > 0 && v > 0 && c[i - 1] > 0 ? Math.log(v / c[i - 1]) : NaN));
const annual = (ctx: Ctx) => Math.sqrt((365 * 86_400) / Math.max(1, ctx.barSeconds));

/* ── volume ──────────────────────────────────────────────────────────────── */

const adLine = (b: Bars) =>
  cum(b.c.map((c, i) => (b.h[i] - b.l[i] ? (((c - b.l[i]) - (b.h[i] - c)) / (b.h[i] - b.l[i])) * b.v[i] : 0)));

/* ── levels ──────────────────────────────────────────────────────────────── */

function pivots(b: Bars, ctx: Ctx) {
  /* Intraday charts pivot on the previous day; daily and up on the previous week. */
  const periodOf = ctx.barSeconds < 86_400 ? ctx.dayOf : (t: number) => Math.floor((t - 4 * 86_400) / 604_800);
  const keys = ["P", "R1", "S1", "R2", "S2", "R3", "S3"] as const;
  const out: Record<(typeof keys)[number], Series> = Object.fromEntries(keys.map((k) => [k, b.c.map(() => NaN)])) as never;
  let period = NaN;
  let cur = { h: -Infinity, l: Infinity, c: NaN };
  let prev: typeof cur | null = null;
  for (let i = 0; i < b.c.length; i++) {
    const p = periodOf(b.t[i]);
    if (p !== period) {
      if (Number.isFinite(period)) prev = cur;
      period = p;
      cur = { h: -Infinity, l: Infinity, c: NaN };
    }
    cur.h = Math.max(cur.h, b.h[i]);
    cur.l = Math.min(cur.l, b.l[i]);
    cur.c = b.c[i];
    if (!prev) continue;
    const P = (prev.h + prev.l + prev.c) / 3;
    const range = prev.h - prev.l;
    out.P[i] = P;
    out.R1[i] = 2 * P - prev.l;
    out.S1[i] = 2 * P - prev.h;
    out.R2[i] = P + range;
    out.S2[i] = P - range;
    out.R3[i] = prev.h + 2 * (P - prev.l);
    out.S3[i] = prev.l - 2 * (prev.h - P);
  }
  return out;
}

function windowByTime(b: Bars, seconds: number, pick: "h" | "l"): Series {
  const src = b[pick];
  return src.map((_, i) => {
    let v = pick === "h" ? -Infinity : Infinity;
    for (let j = i; j >= 0 && b.t[i] - b.t[j] < seconds; j--) v = pick === "h" ? Math.max(v, src[j]) : Math.min(v, src[j]);
    return v;
  });
}

/* ── the catalogue ───────────────────────────────────────────────────────── */

const LEN = (def: number, name = "Length"): Input => ({ name, def, min: 1, step: 1 });
const NUM = (name: string, def: number, step = 0.1): Input => ({ name, def, step });

export const STUDIES: StudyDef[] = [
  /* Moving averages */
  { id: "sma", name: "Moving Average (SMA)", group: "Moving averages", pane: "price", inputs: [LEN(9)], run: (b, p) => [line("SMA", sma(b.c, n(p[0])), GOLD)] },
  { id: "ema", name: "Moving Average Exponential (EMA)", group: "Moving averages", pane: "price", inputs: [LEN(9)], run: (b, p) => [line("EMA", ema(b.c, n(p[0])), BLUE)] },
  { id: "wma", name: "Moving Average Weighted (WMA)", group: "Moving averages", pane: "price", inputs: [LEN(9)], run: (b, p) => [line("WMA", wma(b.c, n(p[0])), TEAL)] },
  {
    id: "dema", name: "Double EMA (DEMA)", group: "Moving averages", pane: "price", inputs: [LEN(9)],
    run: (b, p) => { const e1 = ema(b.c, n(p[0])); const e2 = ema(e1, n(p[0])); return [line("DEMA", map2(e1, e2, (a, c) => 2 * a - c), VIOLET)]; },
  },
  {
    id: "tema", name: "Triple EMA (TEMA)", group: "Moving averages", pane: "price", inputs: [LEN(9)],
    run: (b, p) => { const e1 = ema(b.c, n(p[0])); const e2 = ema(e1, n(p[0])); const e3 = ema(e2, n(p[0])); return [line("TEMA", map3(e1, e2, e3, (a, c, d) => 3 * (a - c) + d), PINK)]; },
  },
  { id: "smma", name: "Smoothed Moving Average (SMMA)", group: "Moving averages", pane: "price", inputs: [LEN(7)], run: (b, p) => [line("SMMA", rma(b.c, n(p[0])), ORANGE)] },
  { id: "kama", name: "Moving Average Adaptive (KAMA)", group: "Moving averages", pane: "price", inputs: [LEN(10), LEN(2, "Fast"), LEN(30, "Slow")], run: (b, p) => [line("KAMA", kama(b.c, n(p[0]), n(p[1]), n(p[2])), TEAL)] },
  { id: "hamming", name: "Moving Average Hamming", group: "Moving averages", pane: "price", inputs: [LEN(10)], run: (b, p) => [line("Hamming MA", hamming(b.c, n(p[0])), GOLD)] },
  {
    id: "mamulti", name: "Moving Average Multiple", group: "Moving averages", pane: "price",
    inputs: [LEN(20, "MA 1"), LEN(50, "MA 2"), LEN(100, "MA 3"), LEN(200, "MA 4")],
    run: (b, p) => [line("MA 1", sma(b.c, n(p[0])), BLUE), line("MA 2", sma(b.c, n(p[1])), GOLD), line("MA 3", sma(b.c, n(p[2])), VIOLET), line("MA 4", sma(b.c, n(p[3])), PINK)],
  },
  { id: "alma", name: "Arnaud Legoux Moving Average (ALMA)", group: "Moving averages", pane: "price", inputs: [LEN(9), NUM("Offset", 0.85, 0.05), NUM("Sigma", 6, 0.5)], run: (b, p) => [line("ALMA", alma(b.c, n(p[0]), p[1], p[2]), VIOLET)] },
  { id: "hma", name: "Hull Moving Average (HMA)", group: "Moving averages", pane: "price", inputs: [LEN(9)], run: (b, p) => [line("HMA", hma(b.c, n(p[0])), TEAL)] },
  { id: "lsma", name: "Least Squares Moving Average (LSMA)", group: "Moving averages", pane: "price", inputs: [LEN(25), { name: "Offset", def: 0, step: 1 }], run: (b, p) => [line("LSMA", linreg(b.c, n(p[0]), Math.round(p[1])), BLUE)] },
  { id: "mcginley", name: "McGinley Dynamic", group: "Moving averages", pane: "price", inputs: [LEN(14)], run: (b, p) => [line("McGinley", mcginley(b.c, n(p[0])), GOLD)] },
  { id: "vwma", name: "Volume Weighted Moving Average (VWMA)", group: "Moving averages", pane: "price", inputs: [LEN(20)], run: (b, p) => [line("VWMA", vwma(b, n(p[0])), PINK)] },
  { id: "emacross", name: "EMA Cross", group: "Moving averages", pane: "price", inputs: [LEN(9, "Short"), LEN(26, "Long")], run: (b, p) => [line("Short", ema(b.c, n(p[0])), BLUE), line("Long", ema(b.c, n(p[1])), ORANGE)] },
  { id: "macross", name: "MA Cross", group: "Moving averages", pane: "price", inputs: [LEN(9, "Short"), LEN(21, "Long")], run: (b, p) => [line("Short", sma(b.c, n(p[0])), BLUE), line("Long", sma(b.c, n(p[1])), ORANGE)] },
  { id: "maemacross", name: "MA with EMA Cross", group: "Moving averages", pane: "price", inputs: [LEN(10, "MA"), LEN(10, "EMA")], run: (b, p) => [line("MA", sma(b.c, n(p[0])), GOLD), line("EMA", ema(b.c, n(p[1])), BLUE)] },
  { id: "machannel", name: "Moving Average Channel", group: "Moving averages", pane: "price", inputs: [LEN(20)], run: (b, p) => [line("Upper", sma(b.h, n(p[0])), TEAL), line("Lower", sma(b.l, n(p[0])), TEAL)] },
  {
    id: "gmma", name: "Guppy Multiple Moving Average (GMMA)", group: "Moving averages", pane: "price", inputs: [],
    run: (b) => [
      ...[3, 5, 8, 10, 12, 15].map((k) => line(`Short ${k}`, ema(b.c, k), BLUE)),
      ...[30, 35, 40, 45, 50, 60].map((k) => line(`Long ${k}`, ema(b.c, k), ORANGE)),
    ],
  },
  {
    id: "envelopes", name: "Envelopes", group: "Moving averages", pane: "price", inputs: [LEN(20), NUM("Percent", 10, 0.5)],
    run: (b, p) => { const m = sma(b.c, n(p[0])); const k = p[1] / 100; return [line("Upper", m.map((v) => v * (1 + k)), TEAL), line("Basis", m, GREY, { dashed: true }), line("Lower", m.map((v) => v * (1 - k)), TEAL)]; },
  },
  {
    id: "pricechannel", name: "Price Channel", group: "Moving averages", pane: "price", inputs: [LEN(20)],
    run: (b, p) => { const hi = highest(b.h, n(p[0])); const lo = lowest(b.l, n(p[0])); return [line("High", hi, TEAL), line("Mid", map2(hi, lo, (a, c) => (a + c) / 2), GREY, { dashed: true }), line("Low", lo, TEAL)]; },
  },

  /* Trend */
  {
    id: "ichimoku", name: "Ichimoku Cloud", group: "Trend", pane: "price",
    inputs: [LEN(9, "Conversion"), LEN(26, "Base"), LEN(52, "Span B"), LEN(26, "Displacement")],
    run: (b, p) => {
      const mid = (len: number) => map2(highest(b.h, len), lowest(b.l, len), (h, l) => (h + l) / 2);
      const conv = mid(n(p[0]));
      const base = mid(n(p[1]));
      const d = n(p[3]) - 1;
      return [
        line("Conversion", conv, BLUE),
        line("Base", base, ORANGE),
        line("Lagging", shift(b.c, -d), VIOLET),
        line("Lead A", shift(map2(conv, base, (a, c) => (a + c) / 2), d), UP_LINE),
        line("Lead B", shift(mid(n(p[2])), d), DOWN_LINE),
      ];
    },
  },
  {
    id: "supertrend", name: "SuperTrend", group: "Trend", pane: "price", inputs: [LEN(10, "ATR length"), NUM("Factor", 3, 0.1)],
    run: (b, p) => { const s = supertrend(b, n(p[0]), p[1]); return [line("SuperTrend", s.line, UP_LINE, { width: 2, colors: s.dir.map((d) => (d === 1 ? UP_LINE : DOWN_LINE)) })]; },
  },
  {
    id: "psar", name: "Parabolic SAR", group: "Trend", pane: "price", inputs: [NUM("Start", 0.02, 0.01), NUM("Increment", 0.02, 0.01), NUM("Maximum", 0.2, 0.05)],
    run: (b, p) => [{ name: "SAR", values: psar(b, p[0], p[1], p[2]), kind: "points", color: BLUE }],
  },
  {
    id: "aroon", name: "Aroon", group: "Trend", pane: "own", inputs: [LEN(14)],
    run: (b, p) => { const len = n(p[0]); return [line("Up", barsSince(b.h, len, "high").map((s) => (100 * (len - s)) / len), UP_LINE), line("Down", barsSince(b.l, len, "low").map((s) => (100 * (len - s)) / len), DOWN_LINE)]; },
  },
  { id: "adx", name: "Average Directional Index (ADX)", group: "Trend", pane: "own", inputs: [LEN(14, "ADX smoothing"), LEN(14, "DI length")], run: (b, p) => [line("ADX", dmi(b, n(p[1]), n(p[0])).adx, VIOLET)] },
  {
    id: "dmi", name: "Directional Movement (DMI)", group: "Trend", pane: "own", inputs: [LEN(14, "ADX smoothing"), LEN(14, "DI length")],
    run: (b, p) => { const d = dmi(b, n(p[1]), n(p[0])); return [line("+DI", d.plus, UP_LINE), line("−DI", d.minus, DOWN_LINE), line("ADX", d.adx, VIOLET)]; },
  },
  {
    id: "vortex", name: "Vortex Indicator", group: "Trend", pane: "own", inputs: [LEN(14)],
    run: (b, p) => {
      const len = n(p[0]);
      const vmp = sum(b.h.map((h, i) => (i ? Math.abs(h - b.l[i - 1]) : NaN)), len);
      const vmm = sum(b.l.map((l, i) => (i ? Math.abs(l - b.h[i - 1]) : NaN)), len);
      const tr = sum(trueRange(b.h, b.l, b.c), len);
      return [line("VI+", map2(vmp, tr, (a, t) => a / t), UP_LINE), line("VI−", map2(vmm, tr, (a, t) => a / t), DOWN_LINE)];
    },
  },
  { id: "lrc", name: "Linear Regression Curve", group: "Trend", pane: "price", inputs: [LEN(9)], run: (b, p) => [line("LinReg", linreg(b.c, n(p[0])), PINK)] },
  { id: "lrs", name: "Linear Regression Slope", group: "Trend", pane: "own", inputs: [LEN(9)], run: (b, p) => [line("Slope", linregSlope(b.c, n(p[0])), BLUE)] },
  {
    id: "alligator", name: "Williams Alligator", group: "Trend", pane: "price", inputs: [LEN(13, "Jaw"), LEN(8, "Teeth"), LEN(5, "Lips")],
    run: (b, p) => { const m = hl2(b); return [line("Jaw", shift(rma(m, n(p[0])), 8), BLUE), line("Teeth", shift(rma(m, n(p[1])), 5), DOWN_LINE), line("Lips", shift(rma(m, n(p[2])), 3), UP_LINE)]; },
  },
  {
    id: "fractal", name: "Williams Fractal", group: "Trend", pane: "price", inputs: [LEN(2, "Periods")],
    run: (b, p) => {
      const k = n(p[0]);
      const hi = b.h.map((h, i) => { if (i < k || i + k >= b.h.length) return NaN; for (let j = 1; j <= k; j++) if (!(h > b.h[i - j] && h > b.h[i + j])) return NaN; return h; });
      const lo = b.l.map((l, i) => { if (i < k || i + k >= b.l.length) return NaN; for (let j = 1; j <= k; j++) if (!(l < b.l[i - j] && l < b.l[i + j])) return NaN; return l; });
      return [{ name: "Up fractal", values: hi, kind: "points", color: DOWN_LINE }, { name: "Down fractal", values: lo, kind: "points", color: UP_LINE }];
    },
  },
  { id: "zigzag", name: "Zig Zag", group: "Trend", pane: "price", inputs: [NUM("Deviation %", 5, 0.5), LEN(10, "Depth")], run: (b, p) => [{ name: "Zig Zag", values: zigzag(b, p[0], p[1]), color: GOLD, width: 2 }] },
  {
    id: "tsindex", name: "Trend Strength Index", group: "Trend", pane: "own", inputs: [LEN(14)], levels: [0],
    run: (b, p) => [line("TSI", correlation(b.c, b.c.map((_, i) => i), n(p[0])), BLUE)],
  },
  {
    id: "majority", name: "Majority Rule", group: "Trend", pane: "own", inputs: [LEN(14)], levels: [50],
    run: (b, p) => [line("Majority", sma(b.c.map((c, i) => (i && c > b.c[i - 1] ? 100 : i ? 0 : NaN)), n(p[0])), VIOLET)],
  },

  /* Momentum */
  { id: "rsi", name: "Relative Strength Index (RSI)", group: "Momentum", pane: "own", inputs: [LEN(14)], levels: [70, 30], run: (b, p) => [line("RSI", rsiOf(b.c, n(p[0])), VIOLET)] },
  {
    id: "stoch", name: "Stochastic", group: "Momentum", pane: "own", inputs: [LEN(14, "%K length"), LEN(1, "%K smoothing"), LEN(3, "%D smoothing")], levels: [80, 20],
    run: (b, p) => { const k = sma(stoch(b, b.c, b.h, b.l, n(p[0])), n(p[1])); return [line("%K", k, BLUE), line("%D", sma(k, n(p[2])), ORANGE)]; },
  },
  {
    id: "stochrsi", name: "Stochastic RSI", group: "Momentum", pane: "own", inputs: [LEN(3, "K"), LEN(3, "D"), LEN(14, "RSI length"), LEN(14, "Stoch length")], levels: [80, 20],
    run: (b, p) => { const r = rsiOf(b.c, n(p[2])); const k = sma(stoch(b, r, r, r, n(p[3])), n(p[0])); return [line("K", k, BLUE), line("D", sma(k, n(p[1])), ORANGE)]; },
  },
  {
    id: "macd", name: "MACD", group: "Momentum", pane: "own", inputs: [LEN(12, "Fast"), LEN(26, "Slow"), LEN(9, "Signal")],
    run: (b, p) => {
      const m = map2(ema(b.c, n(p[0])), ema(b.c, n(p[1])), (a, c) => a - c);
      const s = ema(m, n(p[2]));
      return [hist("Histogram", map2(m, s, (a, c) => a - c)), line("MACD", m, BLUE), line("Signal", s, ORANGE)];
    },
  },
  {
    id: "cci", name: "Commodity Channel Index (CCI)", group: "Momentum", pane: "own", inputs: [LEN(20)], levels: [100, -100],
    run: (b, p) => { const tp = hlc3(b); return [line("CCI", map3(tp, sma(tp, n(p[0])), meanDev(tp, n(p[0])), (t, m, d) => (d ? (t - m) / (0.015 * d) : 0)), BLUE)]; },
  },
  {
    id: "willr", name: "Williams %R", group: "Momentum", pane: "own", inputs: [LEN(14)], levels: [-20, -80],
    run: (b, p) => [line("%R", map3(b.c, highest(b.h, n(p[0])), lowest(b.l, n(p[0])), (c, h, l) => (h - l ? (-100 * (h - c)) / (h - l) : -50)), VIOLET)],
  },
  { id: "mom", name: "Momentum", group: "Momentum", pane: "own", inputs: [LEN(10)], levels: [0], run: (b, p) => [line("Momentum", change(b.c, n(p[0])), BLUE)] },
  { id: "roc", name: "Rate Of Change (ROC)", group: "Momentum", pane: "own", inputs: [LEN(9)], levels: [0], run: (b, p) => [line("ROC", roc(b.c, n(p[0])), BLUE)] },
  {
    id: "ao", name: "Awesome Oscillator", group: "Momentum", pane: "own", inputs: [],
    run: (b) => { const ao = map2(sma(hl2(b), 5), sma(hl2(b), 34), (a, c) => a - c); return [{ name: "AO", values: ao, kind: "hist", colors: ao.map((v, i) => (v >= (ao[i - 1] ?? v) ? UP : DOWN)) }]; },
  },
  {
    id: "ac", name: "Accelerator Oscillator", group: "Momentum", pane: "own", inputs: [],
    run: (b) => { const ao = map2(sma(hl2(b), 5), sma(hl2(b), 34), (a, c) => a - c); const ac = map2(ao, sma(ao, 5), (a, c) => a - c); return [{ name: "AC", values: ac, kind: "hist", colors: ac.map((v, i) => (v >= (ac[i - 1] ?? v) ? UP : DOWN)) }]; },
  },
  {
    id: "cmo", name: "Chande Momentum Oscillator", group: "Momentum", pane: "own", inputs: [LEN(9)], levels: [50, -50],
    run: (b, p) => { const d = change(b.c); const u = sum(d.map((x) => Math.max(x, 0)), n(p[0])); const w = sum(d.map((x) => Math.max(-x, 0)), n(p[0])); return [line("CMO", map2(u, w, (a, c) => (a + c ? (100 * (a - c)) / (a + c) : 0)), BLUE)]; },
  },
  {
    id: "crsi", name: "Connors RSI", group: "Momentum", pane: "own", inputs: [LEN(3, "RSI length"), LEN(2, "Up/down length"), LEN(100, "ROC length")], levels: [70, 30],
    run: (b, p) => [line("CRSI", map3(rsiOf(b.c, n(p[0])), rsiOf(streak(b.c), n(p[1])), percentRank(roc(b.c, 1), n(p[2])), (a, c, d) => (a + c + d) / 3), VIOLET)],
  },
  {
    id: "coppock", name: "Coppock Curve", group: "Momentum", pane: "own", inputs: [LEN(10, "WMA length"), LEN(14, "Long ROC"), LEN(11, "Short ROC")], levels: [0],
    run: (b, p) => [line("Coppock", wma(map2(roc(b.c, n(p[1])), roc(b.c, n(p[2])), (a, c) => a + c), n(p[0])), BLUE)],
  },
  {
    id: "dpo", name: "Detrended Price Oscillator (DPO)", group: "Momentum", pane: "own", inputs: [LEN(21)], levels: [0],
    run: (b, p) => { const len = n(p[0]); return [line("DPO", map2(b.c, shift(sma(b.c, len), Math.floor(len / 2) + 1), (c, m) => c - m), BLUE)]; },
  },
  { id: "fisher", name: "Fisher Transform", group: "Momentum", pane: "own", inputs: [LEN(9)], levels: [1.5, -1.5], run: (b, p) => { const f = fisher(b, n(p[0])); return [line("Fisher", f.fish, BLUE), line("Trigger", f.trig, ORANGE)]; } },
  {
    id: "kst", name: "Know Sure Thing (KST)", group: "Momentum", pane: "own", inputs: [LEN(9, "Signal")], levels: [0],
    run: (b, p) => {
      const r = (l: number, s: number) => sma(roc(b.c, l), s);
      const a = r(10, 10), c = r(15, 10), d = r(20, 10), e = r(30, 15);
      const k = a.map((v, i) => v + 2 * c[i] + 3 * d[i] + 4 * e[i]);
      return [line("KST", k, BLUE), line("Signal", sma(k, n(p[0])), ORANGE)];
    },
  },
  {
    id: "ppo", name: "Price Oscillator", group: "Momentum", pane: "own", inputs: [LEN(10, "Short"), LEN(21, "Long")], levels: [0],
    run: (b, p) => [line("PPO", map2(ema(b.c, n(p[0])), ema(b.c, n(p[1])), (a, c) => (c ? (100 * (a - c)) / c : 0)), BLUE)],
  },
  { id: "rci", name: "Rank Correlation Index", group: "Momentum", pane: "own", inputs: [LEN(9)], levels: [80, -80], run: (b, p) => [line("RCI", rci(b.c, n(p[0])), VIOLET)] },
  {
    id: "rvgi", name: "Relative Vigor Index", group: "Momentum", pane: "own", inputs: [LEN(10)], levels: [0],
    run: (b, p) => {
      const num = sum(swma(map2(b.c, b.o, (c, o) => c - o)), n(p[0]));
      const den = sum(swma(map2(b.h, b.l, (h, l) => h - l)), n(p[0]));
      const r = map2(num, den, (a, d) => (d ? a / d : 0));
      return [line("RVGI", r, UP_LINE), line("Signal", swma(r), DOWN_LINE)];
    },
  },
  {
    id: "smii", name: "SMI Ergodic Indicator", group: "Momentum", pane: "own", inputs: [LEN(5, "Short"), LEN(20, "Long"), LEN(5, "Signal")], levels: [0],
    run: (b, p) => { const e = tsi(b.c, n(p[1]), n(p[0])); return [line("SMI", e, BLUE), line("Signal", ema(e, n(p[2])), ORANGE)]; },
  },
  {
    id: "smio", name: "SMI Ergodic Oscillator", group: "Momentum", pane: "own", inputs: [LEN(5, "Short"), LEN(20, "Long"), LEN(5, "Signal")],
    run: (b, p) => { const e = tsi(b.c, n(p[1]), n(p[0])); return [hist("Oscillator", map2(e, ema(e, n(p[2])), (a, c) => a - c))]; },
  },
  {
    id: "trix", name: "TRIX", group: "Momentum", pane: "own", inputs: [LEN(18)], levels: [0],
    run: (b, p) => { const l = n(p[0]); return [line("TRIX", change(ema(ema(ema(b.c.map((c) => Math.log(c)), l), l), l)).map((v) => v * 10_000), VIOLET)]; },
  },
  {
    id: "tsi", name: "True Strength Indicator", group: "Momentum", pane: "own", inputs: [LEN(25, "Long"), LEN(13, "Short"), LEN(13, "Signal")], levels: [0],
    run: (b, p) => { const t = tsi(b.c, n(p[0]), n(p[1])); return [line("TSI", t, BLUE), line("Signal", ema(t, n(p[2])), ORANGE)]; },
  },
  {
    id: "uo", name: "Ultimate Oscillator", group: "Momentum", pane: "own", inputs: [LEN(7, "Fast"), LEN(14, "Middle"), LEN(28, "Slow")], levels: [70, 30],
    run: (b, p) => {
      const bp = b.c.map((c, i) => (i ? c - Math.min(b.l[i], b.c[i - 1]) : NaN));
      const tr = b.c.map((_, i) => (i ? Math.max(b.h[i], b.c[i - 1]) - Math.min(b.l[i], b.c[i - 1]) : NaN));
      const avg = (l: number) => map2(sum(bp, l), sum(tr, l), (a, t) => (t ? a / t : 0));
      return [line("UO", map3(avg(n(p[0])), avg(n(p[1])), avg(n(p[2])), (f, m, s) => (100 * (4 * f + 2 * m + s)) / 7), VIOLET)];
    },
  },
  { id: "bop", name: "Balance of Power", group: "Momentum", pane: "own", inputs: [], levels: [0], run: (b) => [line("BOP", b.c.map((c, i) => (b.h[i] - b.l[i] ? (c - b.o[i]) / (b.h[i] - b.l[i]) : 0)), PINK)] },
  { id: "efi", name: "Elder's Force Index", group: "Momentum", pane: "own", inputs: [LEN(13)], levels: [0], run: (b, p) => [line("EFI", ema(map2(change(b.c), b.v, (d, v) => d * v), n(p[0])), PINK)] },
  { id: "asi", name: "Accumulative Swing Index", group: "Momentum", pane: "own", inputs: [NUM("Limit move", 10, 1)], run: (b, p) => [line("ASI", swingIndex(b, p[0]), BLUE)] },

  /* Volatility */
  {
    id: "bb", name: "Bollinger Bands", group: "Volatility", pane: "price", inputs: [LEN(20), NUM("StdDev", 2, 0.1)],
    run: (b, p) => { const m = sma(b.c, n(p[0])); const s = stdev(b.c, n(p[0])); return [line("Upper", map2(m, s, (a, d) => a + p[1] * d), GREY), line("Basis", m, GOLD, { dashed: true }), line("Lower", map2(m, s, (a, d) => a - p[1] * d), GREY)]; },
  },
  {
    id: "bbpct", name: "Bollinger Bands %B", group: "Volatility", pane: "own", inputs: [LEN(20), NUM("StdDev", 2, 0.1)], levels: [1, 0],
    run: (b, p) => { const m = sma(b.c, n(p[0])); const s = stdev(b.c, n(p[0])); return [line("%B", map3(b.c, m, s, (c, a, d) => (d ? (c - (a - p[1] * d)) / (2 * p[1] * d) : 0.5)), TEAL)]; },
  },
  {
    id: "bbw", name: "Bollinger Bands Width", group: "Volatility", pane: "own", inputs: [LEN(20), NUM("StdDev", 2, 0.1)],
    run: (b, p) => { const m = sma(b.c, n(p[0])); const s = stdev(b.c, n(p[0])); return [line("BBW", map2(m, s, (a, d) => (a ? (2 * p[1] * d) / a : 0)), TEAL)]; },
  },
  {
    id: "kc", name: "Keltner Channels", group: "Volatility", pane: "price", inputs: [LEN(20), NUM("Multiplier", 2, 0.1), LEN(10, "ATR length")],
    run: (b, p) => { const m = ema(b.c, n(p[0])); const r = atr(b.h, b.l, b.c, n(p[2])); return [line("Upper", map2(m, r, (a, d) => a + p[1] * d), BLUE), line("Basis", m, GREY, { dashed: true }), line("Lower", map2(m, r, (a, d) => a - p[1] * d), BLUE)]; },
  },
  {
    id: "dc", name: "Donchian Channels", group: "Volatility", pane: "price", inputs: [LEN(20)],
    run: (b, p) => { const hi = highest(b.h, n(p[0])); const lo = lowest(b.l, n(p[0])); return [line("Upper", hi, BLUE), line("Basis", map2(hi, lo, (a, c) => (a + c) / 2), ORANGE, { dashed: true }), line("Lower", lo, BLUE)]; },
  },
  {
    id: "seb", name: "Standard Error Bands", group: "Volatility", pane: "price", inputs: [LEN(21), NUM("Multiplier", 2, 0.1)],
    run: (b, p) => {
      const len = n(p[0]);
      const lr = linreg(b.c, len);
      /* Standard error of the regression: residuals of the fitted line over
         the window, divided by n − 2 degrees of freedom. */
      const err = b.c.map((_, i) => {
        if (!Number.isFinite(lr[i])) return NaN;
        let sx = 0, sy = 0, sxy = 0, sxx = 0;
        for (let k = 0; k < len; k++) { const y = b.c[i - len + 1 + k]; sx += k; sy += y; sxy += k * y; sxx += k * k; }
        const slope = (len * sxy - sx * sy) / (len * sxx - sx * sx);
        const icpt = (sy - slope * sx) / len;
        let s = 0;
        for (let k = 0; k < len; k++) s += (b.c[i - len + 1 + k] - (icpt + slope * k)) ** 2;
        return Math.sqrt(s / Math.max(1, len - 2));
      });
      return [line("Upper", map2(lr, err, (a, e) => a + p[1] * e), PINK), line("Middle", lr, GREY, { dashed: true }), line("Lower", map2(lr, err, (a, e) => a - p[1] * e), PINK)];
    },
  },
  { id: "atr", name: "Average True Range (ATR)", group: "Volatility", pane: "own", inputs: [LEN(14)], run: (b, p) => [line("ATR", atr(b.h, b.l, b.c, n(p[0])), DOWN_LINE)] },
  {
    id: "chaikinvol", name: "Chaikin Volatility", group: "Volatility", pane: "own", inputs: [LEN(10), LEN(10, "ROC length")], levels: [0],
    run: (b, p) => [line("Chaikin Volatility", roc(ema(map2(b.h, b.l, (h, l) => h - l), n(p[0])), n(p[1])), PINK)],
  },
  {
    id: "cks", name: "Chande Kroll Stop", group: "Volatility", pane: "price", inputs: [LEN(10, "P"), NUM("X", 1, 0.1), LEN(9, "Q")],
    run: (b, p) => {
      const a = atr(b.h, b.l, b.c, n(p[0]));
      const fh = map2(highest(b.h, n(p[0])), a, (h, x) => h - p[1] * x);
      const fl = map2(lowest(b.l, n(p[0])), a, (l, x) => l + p[1] * x);
      return [line("Stop short", highest(fh, n(p[2])), DOWN_LINE), line("Stop long", lowest(fl, n(p[2])), UP_LINE)];
    },
  },
  {
    id: "chopzone", name: "Chop Zone", group: "Volatility", pane: "own", inputs: [],
    run: (b) => {
      const e = ema(b.c, 34);
      const hi = highest(b.h, 30);
      const lo = lowest(b.l, 30);
      const colors = e.map((v, i) => {
        if (!Number.isFinite(v) || !Number.isFinite(e[i - 1]) || !(hi[i] - lo[i])) return null;
        const span = (25 / (hi[i] - lo[i])) * lo[i];
        const angle = (Math.atan(((e[i - 1] - v) / ((b.h[i] + b.l[i] + b.c[i]) / 3)) * span * 100) * -180) / Math.PI;
        if (angle >= 5) return "#26c6da";
        if (angle >= 3.57) return "#43a047";
        if (angle >= 2.14) return "#a5d6a7";
        if (angle >= 0.71) return "#009688";
        if (angle <= -5) return "#d50000";
        if (angle <= -3.57) return "#e91e63";
        if (angle <= -2.14) return "#ff6d00";
        if (angle <= -0.71) return "#ffb74d";
        return "#fdd835";
      });
      return [{ name: "Chop Zone", values: colors.map((c) => (c ? 1 : NaN)), kind: "hist", colors, quiet: true }];
    },
  },
  {
    id: "chop", name: "Choppiness Index", group: "Volatility", pane: "own", inputs: [LEN(14)], levels: [61.8, 38.2],
    run: (b, p) => { const len = n(p[0]); return [line("CHOP", map3(sum(trueRange(b.h, b.l, b.c), len), highest(b.h, len), lowest(b.l, len), (s, h, l) => (h - l ? (100 * Math.log10(s / (h - l))) / Math.log10(len) : NaN)), GOLD)]; },
  },
  { id: "hv", name: "Historical Volatility", group: "Volatility", pane: "own", inputs: [LEN(10)], run: (b, p, ctx) => [line("HV", stdev(logRet(b.c), n(p[0])).map((s) => 100 * s * annual(ctx)), BLUE)] },
  {
    id: "mass", name: "Mass Index", group: "Volatility", pane: "own", inputs: [LEN(10)], levels: [27, 26.5],
    run: (b, p) => { const r = map2(b.h, b.l, (h, l) => h - l); const e1 = ema(r, 9); return [line("Mass", sum(map2(e1, ema(e1, 9), (a, c) => (c ? a / c : 1)), n(p[0])), PINK)]; },
  },
  {
    id: "rvi", name: "Relative Volatility Index", group: "Volatility", pane: "own", inputs: [LEN(10, "StdDev length"), LEN(14, "Smoothing")], levels: [80, 20],
    run: (b, p) => {
      const s = stdev(b.c, n(p[0]));
      const d = change(b.c);
      const u = ema(s.map((x, i) => (d[i] > 0 ? x : 0)), n(p[1]));
      const w = ema(s.map((x, i) => (d[i] <= 0 ? x : 0)), n(p[1]));
      return [line("RVI", map2(u, w, (a, c) => (a + c ? (100 * a) / (a + c) : 50)), VIOLET)];
    },
  },
  { id: "stdev", name: "Standard Deviation", group: "Volatility", pane: "own", inputs: [LEN(20)], run: (b, p) => [line("StdDev", stdev(b.c, n(p[0])), BLUE)] },
  {
    id: "stderr", name: "Standard Error", group: "Volatility", pane: "own", inputs: [LEN(21)],
    run: (b, p) => [line("StdErr", stdev(b.c, n(p[0])).map((s) => s / Math.sqrt(n(p[0]))), BLUE)],
  },
  { id: "vcc", name: "Volatility Close-to-Close", group: "Volatility", pane: "own", inputs: [LEN(10)], run: (b, p, ctx) => [line("Volatility", stdev(logRet(b.c), n(p[0])).map((s) => 100 * s * annual(ctx)), TEAL)] },
  {
    id: "vzt", name: "Volatility Zero Trend Close-to-Close", group: "Volatility", pane: "own", inputs: [LEN(10)],
    run: (b, p, ctx) => [line("Volatility", sma(logRet(b.c).map((r) => r * r), n(p[0])).map((m) => 100 * Math.sqrt(m) * annual(ctx)), TEAL)],
  },
  {
    id: "vohlc", name: "Volatility O-H-L-C", group: "Volatility", pane: "own", inputs: [LEN(10)],
    /* Garman–Klass: uses the whole bar, not just its close. */
    run: (b, p, ctx) => {
      const gk = b.c.map((c, i) => 0.5 * Math.log(b.h[i] / b.l[i]) ** 2 - (2 * Math.log(2) - 1) * Math.log(c / b.o[i]) ** 2);
      return [line("Volatility", sma(gk, n(p[0])).map((m) => 100 * Math.sqrt(Math.max(m, 0)) * annual(ctx)), TEAL)];
    },
  },

  /* Volume */
  { id: "netvol", name: "Net Volume", group: "Volume", pane: "own", inputs: [], run: (b) => [hist("Net volume", b.v.map((v, i) => (i ? Math.sign(b.c[i] - b.c[i - 1]) * v : 0)))] },
  {
    id: "volosc", name: "Volume Oscillator", group: "Volume", pane: "own", inputs: [LEN(5, "Short"), LEN(10, "Long")], levels: [0],
    run: (b, p) => [line("Volume Osc", map2(ema(b.v, n(p[0])), ema(b.v, n(p[1])), (a, c) => (c ? (100 * (a - c)) / c : 0)), BLUE)],
  },
  { id: "obv", name: "On Balance Volume (OBV)", group: "Volume", pane: "own", inputs: [], run: (b) => [line("OBV", cum(b.v.map((v, i) => (i ? Math.sign(b.c[i] - b.c[i - 1]) * v : 0))), BLUE)] },
  { id: "pvt", name: "Price Volume Trend", group: "Volume", pane: "own", inputs: [], run: (b) => [line("PVT", cum(b.v.map((v, i) => (i && b.c[i - 1] ? ((b.c[i] - b.c[i - 1]) / b.c[i - 1]) * v : 0))), BLUE)] },
  {
    id: "eom", name: "Ease of Movement", group: "Volume", pane: "own", inputs: [LEN(14), NUM("Divisor", 10000, 1000)], levels: [0],
    run: (b, p) => { const m = change(hl2(b)); return [line("EOM", sma(b.v.map((v, i) => (v ? (p[1] * m[i] * (b.h[i] - b.l[i])) / v : 0)), n(p[0])), TEAL)]; },
  },
  { id: "ad", name: "Accumulation/Distribution", group: "Volume", pane: "own", inputs: [], run: (b) => [line("A/D", adLine(b), VIOLET)] },
  {
    id: "cmf", name: "Chaikin Money Flow", group: "Volume", pane: "own", inputs: [LEN(20)], levels: [0],
    run: (b, p) => { const mfv = b.c.map((c, i) => (b.h[i] - b.l[i] ? (((c - b.l[i]) - (b.h[i] - c)) / (b.h[i] - b.l[i])) * b.v[i] : 0)); return [line("CMF", map2(sum(mfv, n(p[0])), sum(b.v, n(p[0])), (a, v) => (v ? a / v : 0)), UP_LINE)]; },
  },
  {
    id: "chaikinosc", name: "Chaikin Oscillator", group: "Volume", pane: "own", inputs: [LEN(3, "Fast"), LEN(10, "Slow")], levels: [0],
    run: (b, p) => { const ad = adLine(b); return [line("Chaikin Osc", map2(ema(ad, n(p[0])), ema(ad, n(p[1])), (a, c) => a - c), PINK)]; },
  },
  {
    id: "mfi", name: "Money Flow Index", group: "Volume", pane: "own", inputs: [LEN(14)], levels: [80, 20],
    run: (b, p) => {
      const tp = hlc3(b);
      const d = change(tp);
      const pos = sum(tp.map((t, i) => (d[i] > 0 ? t * b.v[i] : 0)), n(p[0]));
      const neg = sum(tp.map((t, i) => (d[i] < 0 ? t * b.v[i] : 0)), n(p[0]));
      return [line("MFI", map2(pos, neg, (a, c) => (a + c ? (100 * a) / (a + c) : 50)), VIOLET)];
    },
  },
  {
    id: "klinger", name: "Klinger Oscillator", group: "Volume", pane: "own", inputs: [LEN(34, "Fast"), LEN(55, "Slow"), LEN(13, "Signal")], levels: [0],
    run: (b, p) => { const tp = hlc3(b); const sv = b.v.map((v, i) => (i && tp[i] >= tp[i - 1] ? v : -v)); const k = map2(ema(sv, n(p[0])), ema(sv, n(p[1])), (a, c) => a - c); return [line("KO", k, BLUE), line("Signal", ema(k, n(p[2])), ORANGE)]; },
  },

  /* Levels & price */
  {
    id: "hl52", name: "52 Week High/Low", group: "Levels & price", pane: "price", inputs: [],
    run: (b) => [line("52W high", windowByTime(b, 364 * 86_400, "h"), UP_LINE, { dashed: true }), line("52W low", windowByTime(b, 364 * 86_400, "l"), DOWN_LINE, { dashed: true })],
  },
  {
    id: "pivots", name: "Pivot Points Standard", group: "Levels & price", pane: "price", inputs: [],
    run: (b, _p, ctx) => {
      const pv = pivots(b, ctx);
      return [
        line("P", pv.P, GOLD, { steps: true }),
        line("R1", pv.R1, DOWN_LINE, { steps: true }), line("S1", pv.S1, UP_LINE, { steps: true }),
        line("R2", pv.R2, DOWN_LINE, { steps: true, dashed: true }), line("S2", pv.S2, UP_LINE, { steps: true, dashed: true }),
        line("R3", pv.R3, DOWN_LINE, { steps: true, dashed: true }), line("S3", pv.S3, UP_LINE, { steps: true, dashed: true }),
      ];
    },
  },
  { id: "avgprice", name: "Average Price", group: "Levels & price", pane: "price", inputs: [], run: (b) => [line("OHLC/4", ohlc4(b), TEAL)] },
  { id: "medprice", name: "Median Price", group: "Levels & price", pane: "price", inputs: [], run: (b) => [line("HL/2", hl2(b), TEAL)] },
  { id: "typprice", name: "Typical Price", group: "Levels & price", pane: "price", inputs: [], run: (b) => [line("HLC/3", hlc3(b), TEAL)] },
  {
    id: "vwap", name: "Volume Weighted Average Price (VWAP)", group: "Volume", pane: "price", inputs: [],
    /* Restarts each day in the chart's clock. Volume is dollars, so the
       coin-weighted mean is Σ dollars / Σ (dollars ÷ price) — see indicators.ts. */
    run: (b, _p, ctx) => {
      const tp = hlc3(b);
      let day = NaN, dollars = 0, coins = 0;
      return [line("VWAP", tp.map((t, i) => {
        const d = ctx.dayOf(b.t[i]);
        if (d !== day) { day = d; dollars = 0; coins = 0; }
        if (b.v[i] > 0 && t > 0) { dollars += b.v[i]; coins += b.v[i] / t; }
        return coins > 0 ? dollars / coins : t;
      }), PINK, { width: 2 })];
    },
  },
];

export const STUDY_BY_ID = new Map(STUDIES.map((s) => [s.id, s]));

