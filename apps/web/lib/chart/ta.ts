/**
 * Technical-analysis building blocks over plain number arrays.
 *
 * Every function returns an array the same length as its input, with NaN
 * wherever the value is not yet defined (the first `n - 1` bars of a
 * 20-bar average, say). NaN, not zero: an indicator drawn at zero before it
 * exists is a line that lies, and the chart layer skips NaN entirely.
 *
 * Conventions follow TradingView's (Pine's ta.* functions), so a line here
 * sits where a trader expects it: EMAs and Wilder averages are seeded with a
 * simple average, deviations divide by n, not n - 1.
 */

export type Series = number[];

const nan = (n: number): Series => new Array(n).fill(NaN);
const ok = (v: number) => Number.isFinite(v);

/** True when the `n` values ending at `i` are all defined. */
function full(src: Series, i: number, n: number): boolean {
  if (i < n - 1) return false;
  for (let j = i - n + 1; j <= i; j++) if (!ok(src[j])) return false;
  return true;
}

export function sma(src: Series, n: number): Series {
  const out = nan(src.length);
  for (let i = 0; i < src.length; i++) {
    if (!full(src, i, n)) continue;
    let s = 0;
    for (let j = i - n + 1; j <= i; j++) s += src[j];
    out[i] = s / n;
  }
  return out;
}

/** Exponential average with smoothing `alpha`, seeded with the SMA of its first n defined values. */
function smoothed(src: Series, n: number, alpha: number): Series {
  const out = nan(src.length);
  let prev = NaN;
  for (let i = 0; i < src.length; i++) {
    if (!ok(prev)) {
      if (full(src, i, n)) {
        let s = 0;
        for (let j = i - n + 1; j <= i; j++) s += src[j];
        prev = s / n;
        out[i] = prev;
      }
      continue;
    }
    if (ok(src[i])) prev = alpha * src[i] + (1 - alpha) * prev;
    out[i] = prev;
  }
  return out;
}

export const ema = (src: Series, n: number) => smoothed(src, n, 2 / (n + 1));
/** Wilder's moving average (RMA / SMMA), used by RSI, ATR and ADX. */
export const rma = (src: Series, n: number) => smoothed(src, n, 1 / n);

export function wma(src: Series, n: number): Series {
  const out = nan(src.length);
  const denom = (n * (n + 1)) / 2;
  for (let i = 0; i < src.length; i++) {
    if (!full(src, i, n)) continue;
    let s = 0;
    for (let k = 0; k < n; k++) s += src[i - k] * (n - k);
    out[i] = s / denom;
  }
  return out;
}

/** Weighted by an arbitrary window, newest weight last. */
export function weighted(src: Series, weights: number[]): Series {
  const n = weights.length;
  const total = weights.reduce((a, b) => a + b, 0);
  const out = nan(src.length);
  for (let i = 0; i < src.length; i++) {
    if (!full(src, i, n)) continue;
    let s = 0;
    for (let k = 0; k < n; k++) s += src[i - n + 1 + k] * weights[k];
    out[i] = s / total;
  }
  return out;
}

/** Symmetric 4-bar weighted average (1,2,2,1), Pine's ta.swma. */
export const swma = (src: Series) => weighted(src, [1, 2, 2, 1]);

export function stdev(src: Series, n: number): Series {
  const out = nan(src.length);
  const m = sma(src, n);
  for (let i = 0; i < src.length; i++) {
    if (!ok(m[i])) continue;
    let s = 0;
    for (let j = i - n + 1; j <= i; j++) s += (src[j] - m[i]) ** 2;
    out[i] = Math.sqrt(s / n);
  }
  return out;
}

/** Mean absolute deviation, for CCI. */
export function meanDev(src: Series, n: number): Series {
  const out = nan(src.length);
  const m = sma(src, n);
  for (let i = 0; i < src.length; i++) {
    if (!ok(m[i])) continue;
    let s = 0;
    for (let j = i - n + 1; j <= i; j++) s += Math.abs(src[j] - m[i]);
    out[i] = s / n;
  }
  return out;
}

export function highest(src: Series, n: number): Series {
  const out = nan(src.length);
  for (let i = 0; i < src.length; i++) {
    if (!full(src, i, n)) continue;
    let v = -Infinity;
    for (let j = i - n + 1; j <= i; j++) v = Math.max(v, src[j]);
    out[i] = v;
  }
  return out;
}

export function lowest(src: Series, n: number): Series {
  const out = nan(src.length);
  for (let i = 0; i < src.length; i++) {
    if (!full(src, i, n)) continue;
    let v = Infinity;
    for (let j = i - n + 1; j <= i; j++) v = Math.min(v, src[j]);
    out[i] = v;
  }
  return out;
}

/** Bars since the highest (or lowest) value in the last n + 1 bars. */
export function barsSince(src: Series, n: number, pick: "high" | "low"): Series {
  const out = nan(src.length);
  for (let i = n; i < src.length; i++) {
    let best = i;
    for (let j = i - n; j <= i; j++) {
      if (pick === "high" ? src[j] >= src[best] : src[j] <= src[best]) best = j;
    }
    out[i] = i - best;
  }
  return out;
}

export function sum(src: Series, n: number): Series {
  const out = nan(src.length);
  for (let i = 0; i < src.length; i++) {
    if (!full(src, i, n)) continue;
    let s = 0;
    for (let j = i - n + 1; j <= i; j++) s += src[j];
    out[i] = s;
  }
  return out;
}

/** src[i] - src[i - n]. */
export function change(src: Series, n = 1): Series {
  return src.map((v, i) => (i >= n && ok(v) && ok(src[i - n]) ? v - src[i - n] : NaN));
}

/** Percent rate of change over n bars. */
export function roc(src: Series, n: number): Series {
  return src.map((v, i) => (i >= n && ok(v) && src[i - n] ? (100 * (v - src[i - n])) / src[i - n] : NaN));
}

export function cum(src: Series): Series {
  let s = 0;
  return src.map((v) => (s += ok(v) ? v : 0));
}

/** Shift a series to the right by n bars (positive) or left (negative), within its own length. */
export function shift(src: Series, n: number): Series {
  const out = nan(src.length);
  for (let i = 0; i < src.length; i++) {
    const j = i - n;
    if (j >= 0 && j < src.length) out[i] = src[j];
  }
  return out;
}

export const map2 = (a: Series, b: Series, f: (x: number, y: number) => number): Series =>
  a.map((x, i) => (ok(x) && ok(b[i]) ? f(x, b[i]) : NaN));

export const map3 = (a: Series, b: Series, c: Series, f: (x: number, y: number, z: number) => number): Series =>
  a.map((x, i) => (ok(x) && ok(b[i]) && ok(c[i]) ? f(x, b[i], c[i]) : NaN));

export function trueRange(h: Series, l: Series, c: Series): Series {
  return h.map((hi, i) =>
    i === 0 ? hi - l[i] : Math.max(hi - l[i], Math.abs(hi - c[i - 1]), Math.abs(l[i] - c[i - 1])),
  );
}

export const atr = (h: Series, l: Series, c: Series, n: number) => rma(trueRange(h, l, c), n);

/** Wilder's RSI of any series. */
export function rsiOf(src: Series, n: number): Series {
  const up = change(src).map((d) => (ok(d) ? Math.max(d, 0) : NaN));
  const dn = change(src).map((d) => (ok(d) ? Math.max(-d, 0) : NaN));
  const u = rma(up, n);
  const d = rma(dn, n);
  return map2(u, d, (a, b) => (b === 0 ? (a === 0 ? 50 : 100) : 100 - 100 / (1 + a / b)));
}

/** Least-squares line over n bars, evaluated `offset` bars back from the newest. */
export function linreg(src: Series, n: number, offset = 0): Series {
  const out = nan(src.length);
  for (let i = 0; i < src.length; i++) {
    if (!full(src, i, n)) continue;
    let sx = 0;
    let sy = 0;
    let sxy = 0;
    let sxx = 0;
    for (let k = 0; k < n; k++) {
      const x = k;
      const y = src[i - n + 1 + k];
      sx += x;
      sy += y;
      sxy += x * y;
      sxx += x * x;
    }
    const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
    const intercept = (sy - slope * sx) / n;
    out[i] = intercept + slope * (n - 1 - offset);
  }
  return out;
}

export function linregSlope(src: Series, n: number): Series {
  return map2(linreg(src, n, 0), linreg(src, n, 1), (a, b) => a - b);
}

/** Pearson correlation of two series over n bars. */
export function correlation(a: Series, b: Series, n: number): Series {
  const out = nan(a.length);
  for (let i = 0; i < a.length; i++) {
    if (!full(a, i, n) || !full(b, i, n)) continue;
    let ma = 0;
    let mb = 0;
    for (let j = i - n + 1; j <= i; j++) {
      ma += a[j];
      mb += b[j];
    }
    ma /= n;
    mb /= n;
    let cov = 0;
    let va = 0;
    let vb = 0;
    for (let j = i - n + 1; j <= i; j++) {
      cov += (a[j] - ma) * (b[j] - mb);
      va += (a[j] - ma) ** 2;
      vb += (b[j] - mb) ** 2;
    }
    out[i] = va && vb ? cov / Math.sqrt(va * vb) : NaN;
  }
  return out;
}

/** Percent of the previous n values that are at or below the current one. */
export function percentRank(src: Series, n: number): Series {
  const out = nan(src.length);
  for (let i = n; i < src.length; i++) {
    if (!full(src, i, n + 1)) continue;
    let c = 0;
    for (let j = i - n; j < i; j++) if (src[j] <= src[i]) c++;
    out[i] = (100 * c) / n;
  }
  return out;
}
