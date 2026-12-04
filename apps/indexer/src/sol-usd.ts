import { keep } from "./keeper.ts";

/**
 * SOL in dollars, live. Every memecoin price is measured in SOL on chain;
 * the screen shows dollars, so this is the one number every price is
 * multiplied by — and a stale one makes EVERY price on screen wrong at once.
 *
 * Three layers, so it is never stale and never silently old:
 *   1. Binance's stream, once a second, held up by keeper.ts (15s of silence
 *      and the line is replaced).
 *   2. While the stream is not healthy, a read every 5s from Binance, its
 *      data-api mirror (answers where the main host is blocked), then
 *      Coinbase — a different exchange, so one outage cannot take all three.
 *   3. Past MAX_AGE with nothing from any of them, `usd` is null: the relay
 *      stops quoting dollars rather than quote them off an old SOL price.
 */
const MAX_AGE_MS = 120_000;

export interface SolUsd {
  /** Null when nothing fresher than two minutes is known. */
  readonly usd: number | null;
  /** When the price last changed hands, ms (0 = never). */
  readonly updatedAt: number;
  readonly streamHealthy: boolean;
  close(): void;
}

const READS: [string, (j: any) => number][] = [
  ["https://api.binance.com/api/v3/ticker/price?symbol=SOLUSDT", (j) => Number(j.price)],
  ["https://data-api.binance.vision/api/v3/ticker/price?symbol=SOLUSDT", (j) => Number(j.price)],
  ["https://api.coinbase.com/v2/prices/SOL-USD/spot", (j) => Number(j?.data?.amount)],
];

export function connectSolUsd(log: (l: string) => void = () => {}): SolUsd {
  let usd: number | null = null;
  let updatedAt = 0;
  const take = (p: number) => {
    if (!Number.isFinite(p) || p <= 0) return;
    usd = p;
    updatedAt = Date.now();
  };

  const line = keep({
    name: "sol-usd",
    url: "wss://data-stream.binance.vision/ws/solusdt@miniTicker",
    silentMs: 15_000,
    connectMs: 10_000,
    log,
    onOpen: () => {},
    onMessage: (text) => take(Number(JSON.parse(text).c)),
  });

  let reading = false;
  const readOnce = async () => {
    if (reading) return;
    reading = true;
    try {
      for (const [url, pick] of READS) {
        try {
          const r = await fetch(url, { signal: AbortSignal.timeout(4_000) });
          const p = pick(await r.json());
          if (Number.isFinite(p) && p > 0) return take(p);
        } catch {
          /* the next source */
        }
      }
      log("SOL/USD: every source failed this round");
    } finally {
      reading = false;
    }
  };
  void readOnce();
  const poll = setInterval(() => {
    if (!line.healthy || Date.now() - updatedAt > 10_000) void readOnce();
  }, 5_000);
  poll.unref?.();

  return {
    get usd() {
      return usd !== null && Date.now() - updatedAt <= MAX_AGE_MS ? usd : null;
    },
    get updatedAt() {
      return updatedAt;
    },
    get streamHealthy() {
      return line.healthy;
    },
    close() {
      clearInterval(poll);
      line.close();
    },
  };
}
