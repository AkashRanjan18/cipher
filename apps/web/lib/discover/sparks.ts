import { rows } from "../chain/candles.ts";
import { fresh } from "../cache/fresh.ts";
import type { Frame } from "./view.ts";

/**
 * The small price chart on every Discover row (2 Jan 2027, the user: the
 * trend charts the trenches screens draw beside each coin).
 *
 * One Jupiter chart request per coin, over the window the page is showing,
 * at a size that gives 60-100 points: enough to read a shape, small enough
 * to send eighty of them. Closes only (the routed price, which is the part
 * of Jupiter's candle that is exact; see candles.ts) and dollar volume.
 */
export const SPARK: Record<Frame, { interval: string; count: number }> = {
  "5m": { interval: "15_SECOND", count: 20 },
  "1h": { interval: "1_MINUTE", count: 60 },
  "6h": { interval: "5_MINUTE", count: 72 },
  "24h": { interval: "15_MINUTE", count: 96 },
};

export interface Spark {
  /** Closes, oldest first. */
  c: number[];
  /** Dollar volume per point, same length. */
  v: number[];
}

/* A minute: it is a picture of the window, not a price anyone trades on, and
   the same answer serves everyone looking at the list. */
const SPARK_WINDOW_MS = 60_000;

export function sparkFor(mint: string, frame: Frame): Promise<Spark | null> {
  const s = SPARK[frame];
  return fresh(`spark:${mint}:${frame}`, SPARK_WINDOW_MS, async () => {
    const got = await rows(mint, s.interval, s.count).catch(() => null);
    if (!got || got.length < 2) return null;
    const ok = got.filter((r) => Number.isFinite(r.close) && r.close > 0).sort((a, b) => a.time - b.time);
    if (ok.length < 2) return null;
    return {
      c: ok.map((r) => Number(r.close.toPrecision(5))),
      v: ok.map((r) => Math.round(Number.isFinite(r.volume) ? r.volume : 0)),
    };
  });
}

/** Runs `work` over `items`, at most `n` at a time, keeping the order. */
export async function pooled<T, R>(items: T[], n: number, work: (t: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await work(items[i]);
      }
    }),
  );
  return out;
}
