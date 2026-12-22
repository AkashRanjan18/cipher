import type { Candle } from "../market/types.ts";

/**
 * Indicator and chart-style arithmetic, kept apart from the chart.
 *
 * lightweight-charts draws lines and nothing else: it has no indicators of
 * its own. So the numbers are computed here, as pure functions over the same
 * candles the chart is drawing, and tested without a canvas — the chart is a
 * renderer, this is the maths.
 *
 * Every series comes back as `{ time, value }` points and starts at the first
 * bar where the value is defined. Nothing is padded with zeros: a moving
 * average drawn at 0 for its first nineteen bars is a line that lies.
 */

export interface Point {
  time: number;
  value: number;
}

/** Simple moving average of the closes. */
export function sma(bars: Candle[], length: number): Point[] {
  const out: Point[] = [];
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    sum += bars[i].close;
    if (i >= length) sum -= bars[i - length].close;
    if (i >= length - 1) out.push({ time: bars[i].time, value: sum / length });
  }
  return out;
}

/**
 * Exponential moving average of `values`, seeded with the simple average of
 * the first `length` — the convention TradingView and most terminals use, so
 * the line matches theirs from the first bar it appears on.
 */
function emaOf(values: number[], length: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (values.length < length) return out;
  const k = 2 / (length + 1);
  let prev = 0;
  for (let i = 0; i < length; i++) prev += values[i];
  prev /= length;
  out[length - 1] = prev;
  for (let i = length; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

export function ema(bars: Candle[], length: number): Point[] {
  return zip(bars, emaOf(bars.map((b) => b.close), length));
}

/** Bollinger bands: the SMA, and two standard deviations either side of it. */
export function bollinger(
  bars: Candle[],
  length = 20,
  mult = 2,
): { mid: Point[]; upper: Point[]; lower: Point[] } {
  const mid: Point[] = [];
  const upper: Point[] = [];
  const lower: Point[] = [];
  for (let i = length - 1; i < bars.length; i++) {
    let sum = 0;
    for (let j = i - length + 1; j <= i; j++) sum += bars[j].close;
    const mean = sum / length;
    let sq = 0;
    for (let j = i - length + 1; j <= i; j++) sq += (bars[j].close - mean) ** 2;
    /* Population deviation (divide by n), as TradingView's BB does. */
    const sd = Math.sqrt(sq / length);
    const time = bars[i].time;
    mid.push({ time, value: mean });
    upper.push({ time, value: mean + mult * sd });
    lower.push({ time, value: mean - mult * sd });
  }
  return { mid, upper, lower };
}

/**
 * Volume-weighted average price, restarting each day.
 *
 * CIPHER'S VOLUME IS IN DOLLARS, not coins (see the volume note in
 * terminal.tsx). The textbook formula weights each bar's typical price by
 * coins traded: Σ(price × coins) / Σ(coins). With dollars, price × coins is
 * the dollar figure itself and coins is dollars ÷ price, so it becomes
 * Σ(dollars) / Σ(dollars ÷ price). Same VWAP, from the number we have.
 *
 * `dayOf` maps a bar's time to its day, so the reset can follow the chart's
 * chosen time zone rather than UTC.
 */
export function vwap(bars: Candle[], dayOf: (t: number) => number): Point[] {
  const out: Point[] = [];
  let day = NaN;
  let dollars = 0;
  let coins = 0;
  for (const b of bars) {
    const d = dayOf(b.time);
    if (d !== day) {
      day = d;
      dollars = 0;
      coins = 0;
    }
    const typical = (b.high + b.low + b.close) / 3;
    if (b.volume > 0 && typical > 0) {
      dollars += b.volume;
      coins += b.volume / typical;
    }
    /* A day with no volume yet has no weighted price; the typical price is
       the honest stand-in rather than a gap in the line. */
    out.push({ time: b.time, value: coins > 0 ? dollars / coins : typical });
  }
  return out;
}

/** Relative strength index, Wilder's smoothing — the RSI everyone quotes. */
export function rsi(bars: Candle[], length = 14): Point[] {
  const out: Point[] = [];
  if (bars.length <= length) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= length; i++) {
    const ch = bars[i].close - bars[i - 1].close;
    if (ch > 0) gain += ch;
    else loss -= ch;
  }
  gain /= length;
  loss /= length;
  const value = () => (loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss));
  out.push({ time: bars[length].time, value: value() });
  for (let i = length + 1; i < bars.length; i++) {
    const ch = bars[i].close - bars[i - 1].close;
    gain = (gain * (length - 1) + Math.max(ch, 0)) / length;
    loss = (loss * (length - 1) + Math.max(-ch, 0)) / length;
    out.push({ time: bars[i].time, value: value() });
  }
  return out;
}

/** MACD 12/26/9: the line, its signal, and the histogram between them. */
export function macd(
  bars: Candle[],
  fast = 12,
  slow = 26,
  signal = 9,
): { macd: Point[]; signal: Point[]; hist: Point[] } {
  const closes = bars.map((b) => b.close);
  const f = emaOf(closes, fast);
  const s = emaOf(closes, slow);
  const lineIdx: number[] = [];
  const line: number[] = [];
  for (let i = 0; i < bars.length; i++) {
    const a = f[i];
    const b = s[i];
    if (a !== null && b !== null) {
      lineIdx.push(i);
      line.push(a - b);
    }
  }
  const sig = emaOf(line, signal);
  const out = { macd: [] as Point[], signal: [] as Point[], hist: [] as Point[] };
  for (let k = 0; k < line.length; k++) {
    const time = bars[lineIdx[k]].time;
    out.macd.push({ time, value: line[k] });
    const sv = sig[k];
    if (sv !== null) {
      out.signal.push({ time, value: sv });
      out.hist.push({ time, value: line[k] - sv });
    }
  }
  return out;
}

/**
 * One Heikin Ashi bar from its raw bar and the Heikin Ashi bar before it.
 *
 * Separate from the series version so the chart can extend the forming bar
 * on every tick without recomputing the whole history.
 */
export function heikinAshiBar(raw: Candle, prev: Candle | null): Candle {
  const close = (raw.open + raw.high + raw.low + raw.close) / 4;
  const open = prev ? (prev.open + prev.close) / 2 : (raw.open + raw.close) / 2;
  return {
    time: raw.time,
    open,
    high: Math.max(raw.high, open, close),
    low: Math.min(raw.low, open, close),
    close,
    volume: raw.volume,
  };
}

export function heikinAshi(bars: Candle[]): Candle[] {
  const out: Candle[] = [];
  for (const b of bars) out.push(heikinAshiBar(b, out[out.length - 1] ?? null));
  return out;
}

function zip(bars: Candle[], values: (number | null)[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < bars.length; i++) {
    const v = values[i];
    if (v !== null && Number.isFinite(v)) out.push({ time: bars[i].time, value: v });
  }
  return out;
}
