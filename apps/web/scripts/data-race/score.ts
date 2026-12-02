/**
 * Grades every source against the chain.
 *
 *   node --experimental-strip-types scripts/data-race/score.ts <record.jsonl> [<fomo.txt>]
 *
 * Two numbers per source and token:
 *
 *   OFF    how far the price on screen is from the pool's price at the same
 *          moment, as a median and a 90th percentile.
 *   BEHIND the delay that best lines the source up with the chain: every
 *          shift from 0 to 30s is tried and the one with the smallest error
 *          wins. Only meaningful when the price moved during the window;
 *          a token that sat still is reported as "no moves".
 *
 * cipher's screen is not the /api/prices answer itself: the terminal asks
 * every 5 seconds (sol-prices.tsx), so what a person sees is the answer as of
 * the last ask. That is simulated for all five possible phases and averaged.
 */
import { readFileSync } from "node:fs";

type Pt = [number, number];
const [recFile, fomoFile] = process.argv.slice(2);

const rows = readFileSync(recFile, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const series = new Map<string, Pt[]>();

/*
 * THE CHAIN'S PRICE IS THE LAST TRADE'S PRICE: SOL that moved over tokens that
 * moved, between two readings of the pool's vaults. Not the vaults' ratio —
 * every trade on these pools executes above that ratio, and on a thin pool
 * by 17%. Between two readings with no trade, the last trade's price stands.
 */
const lastVaults = new Map<string, { q: number; b: number }>();
for (const r of rows) {
  if (r.src !== "chain") continue;
  const prev = lastVaults.get(r.sym);
  lastVaults.set(r.sym, { q: r.q, b: r.b });
  if (!prev) continue;
  const dq = r.q - prev.q, db = r.b - prev.b;
  /* A real trade moves the two sides in opposite directions. */
  if (db === 0 || dq === 0 || Math.sign(dq) === Math.sign(db)) continue;
  const k = `chain:${r.sym}`;
  if (!series.has(k)) series.set(k, []);
  const s = series.get(k)!;
  const p = Math.abs(dq / db) * r.sol;
  /* A buy and a sell inside one second net out, and the ratio of what is left
     can be anything. A "trade" at half or double the last one is that, not a
     price. */
  const before = s[s.length - 1]?.[1];
  if (before && (p > before * 2 || p < before / 2)) continue;
  s.push([r.t, p]);
}

for (const r of rows) {
  if (!r.sym || r.src === "chain") continue;
  const k = `${r.src}:${r.sym}`;
  if (!series.has(k)) series.set(k, []);
  series.get(k)!.push([r.t, r.usd]);
}

/* fomo writes tiny prices with a subscript zero count: "$0.0₄4216" reads as
   0.044216 in the page text. The digit after "0.0" is the count whenever that
   reading lands near the chain's price and the literal one does not. */
function fomoValue(shown: string, near: number): number {
  const literal = Number(shown);
  const m = /^0\.0(\d)(\d+)$/.exec(shown);
  if (!m) return literal;
  const sub = Number(`0.${"0".repeat(Number(m[1]))}${m[2]}`);
  return Math.abs(Math.log(sub / near)) < Math.abs(Math.log(literal / near)) ? sub : literal;
}

const fomoWindows = new Map<string, { from: number; to: number }>();
if (fomoFile) {
  for (const line of readFileSync(fomoFile, "utf8").trim().split("\n")) {
    const [sym, packed] = line.split(" ");
    const [t0, body] = packed.split("|");
    let t = Number(t0);
    const pts: Pt[] = [];
    const chain = series.get(`chain:${sym}`) ?? [];
    for (const part of body.split(",")) {
      const [d, v] = part.split(":");
      t += Number(d);
      pts.push([t, fomoValue(v, at(chain, t) ?? Number(v))]);
    }
    series.set(`fomo:${sym}`, pts);
    /* The window is the minute the tab was watched: 60s from the first reading. */
    fomoWindows.set(sym, { from: Number(t0), to: Number(t0) + 60_000 });
  }
}

/** Value of a step series at time t (last point at or before t). */
function at(s: Pt[], t: number): number | undefined {
  let lo = 0, hi = s.length - 1, ans: number | undefined;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (s[mid][0] <= t) {
      ans = s[mid][1];
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

function screen(endpoint: Pt[], phase: number): Pt[] {
  const out: Pt[] = [];
  const start = endpoint[0][0] + phase;
  for (let t = start; t <= endpoint[endpoint.length - 1][0]; t += 5000) {
    const v = at(endpoint, t);
    if (v !== undefined) out.push([t, v]);
  }
  return out;
}

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};

function grade(src: Pt[], chain: Pt[], from: number, to: number) {
  const ts: number[] = [];
  for (let t = from; t <= to; t += 250) ts.push(t);
  const errAt = (lag: number) =>
    ts.flatMap((t) => {
      const s = at(src, t), c = at(chain, t - lag);
      return s && c ? [Math.abs(Math.log(s / c))] : [];
    });
  const off = errAt(0);
  if (off.length === 0) return null;
  /* Did the chain move enough inside the window for a delay to be visible? */
  const cs = ts.map((t) => at(chain, t)).filter((x): x is number => !!x);
  const moved = Math.log(Math.max(...cs) / Math.min(...cs)) > 0.004;
  let best = 0, bestErr = Infinity;
  if (moved) {
    for (let lag = 0; lag <= 30_000; lag += 250) {
      const e = errAt(lag);
      const m = e.reduce((a, b) => a + b, 0) / e.length;
      if (m < bestErr - 1e-9) {
        bestErr = m;
        best = lag;
      }
    }
  }
  return { median: pct(off, 0.5) * 100, p90: pct(off, 0.9) * 100, behind: moved ? best / 1000 : null };
}

const syms = [...new Set(rows.filter((r) => r.sym).map((r) => r.sym))];
const fmt = (g: ReturnType<typeof grade>) =>
  g ? `${g.median.toFixed(2)}% (p90 ${g.p90.toFixed(2)}%), behind ${g.behind === null ? "no moves" : g.behind.toFixed(1) + "s"}` : "no data";

const all: Record<string, { med: number[]; lag: number[] }> = {};
const add = (k: string, g: ReturnType<typeof grade>) => {
  if (!g) return;
  all[k] ??= { med: [], lag: [] };
  all[k].med.push(g.median);
  if (g.behind !== null) all[k].lag.push(g.behind);
};

for (const sym of syms) {
  const chain = series.get(`chain:${sym}`);
  const cipher = series.get(`cipher:${sym}`);
  if (!chain || !cipher) continue;
  const w = fomoWindows.get(sym) ?? { from: chain[0][0], to: chain[chain.length - 1][0] };
  console.log(`\n${sym}  (window ${Math.round((w.to - w.from) / 1000)}s)`);
  const screens = [0, 1000, 2000, 3000, 4000].map((p) => grade(screen(cipher, p), chain, w.from, w.to));
  const ok = screens.filter((g): g is NonNullable<typeof g> => !!g);
  const lags = ok.map((g) => g.behind).filter((x): x is number => x !== null);
  const cScreen = ok.length
    ? {
        median: ok.reduce((a, g) => a + g.median, 0) / ok.length,
        p90: ok.reduce((a, g) => a + g.p90, 0) / ok.length,
        behind: lags.length ? lags.reduce((a, b) => a + b, 0) / lags.length : null,
      }
    : null;
  console.log(`  cipher screen  ${fmt(cScreen)}`);
  add("cipher", cScreen);
  const fomo = series.get(`fomo:${sym}`);
  if (fomo) {
    const g = grade(fomo, chain, w.from, w.to);
    console.log(`  fomo screen    ${fmt(g)}`);
    add("fomo", g);
  }
}

console.log("\nACROSS ALL TOKENS (median of per-token figures)");
for (const [k, v] of Object.entries(all)) {
  console.log(
    `  ${k.padEnd(7)} off ${pct(v.med, 0.5).toFixed(2)}%   behind ${v.lag.length ? pct(v.lag, 0.5).toFixed(1) + "s" : "n/a"} (from ${v.lag.length} tokens that moved)`,
  );
}
