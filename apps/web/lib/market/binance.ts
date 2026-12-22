import type { Candle, Interval } from "./types";
import { intervalSeconds as intervalSecondsOf } from "./intervals.ts";

/**
 * SOL/USDT candles from Binance. Free, keyless, and complete.
 *
 * Chosen over an on-chain aggregator for one reason: every interval returns
 * 1000 unbroken bars with no duplicates and no gaps, back to 2020 on weekly,
 * and rapid calls are not rate limited. GeckoTerminal's free tier 429s after
 * TWO concurrent requests, which is what left charts empty and rendered as
 * "no price history for this pool".
 *
 * cipher: this is a centralised price for one major, not a Solana pool price.
 * It is here to make the chart correct while the on-chain data path is built.
 * When Geyser lands, only this file is replaced — nothing above it changes.
 */

const REST = "https://api.binance.com/api/v3/klines";
const STREAM = "wss://stream.binance.com:9443/ws";

/**
 * The market the terminal opens on.
 *
 * Still a default, no longer the only one — every function below now takes a
 * symbol. The left panel is a navigator, and a navigator cannot exist while
 * the pair is baked into the fetch.
 */
export const SYMBOL = "SOLUSDT";

/* Bar sizes now live in ./intervals.ts, which knows weeks start on Monday and
   months have no fixed length. Re-exported so existing imports keep working. */
export { intervalSeconds, isInterval, INTERVAL_ORDER } from "./intervals.ts";

/**
 * The sizes Binance serves as klines. Only the older-history fallback for a
 * major reaches Binance now, and for a size not on this list it has nothing
 * to add rather than a 400 to surface.
 */
const BINANCE_NATIVE = new Set<Interval>([
  "1s", "1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d", "3d", "1w", "1M",
]);

/** Binance kline: [openTime, open, high, low, close, volume, closeTime, …] */
type Kline = [number, string, string, string, string, string, ...unknown[]];

export async function fetchCandles(
  interval: Interval = "1h",
  limit = 1000,
  symbol: string = SYMBOL,
  /** Unix SECONDS. Only bars that open before it: a page of older history. */
  before?: number,
): Promise<Candle[]> {
  if (!BINANCE_NATIVE.has(interval)) return [];
  const end = before ? `&endTime=${before * 1000 - 1}` : "";
  const res = await fetch(
    `${REST}?symbol=${symbol}&interval=${interval}&limit=${limit}${end}`,
    {
      headers: { Accept: "application/json" },
      // Half a bar. Revalidating faster re-fetches a candle that has not
      // changed; slower leaves the forming bar visibly stale.
      next: { revalidate: Math.max(10, Math.floor(intervalSecondsOf(interval) / 2)) },
    },
  );
  if (!res.ok) throw new Error(`Binance ${res.status}`);

  const rows = (await res.json()) as Kline[];

  /*
   * Binance returns ascending with no repeats, unlike the on-chain
   * aggregators. The dedupe is kept anyway because lightweight-charts throws
   * on a duplicate timestamp and takes the whole page down with it — a cheap
   * guard against a crash that is not recoverable in the UI.
   */
  const byTime = new Map<number, Candle>();
  for (const [t, o, h, l, c, v] of rows) {
    byTime.set(t / 1000, {
      time: t / 1000, // ms → seconds. Charts render blank if you skip this.
      open: +o,
      high: +h,
      low: +l,
      close: +c,
      volume: +v,
    });
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

interface KlineMessage {
  k: { t: number; o: string; h: string; l: string; c: string; v: string };
}

/**
 * Live bars over a websocket — pushed, not polled.
 *
 * This is what makes a chart feel alive. Polling moves the last bar in steps
 * as fast as the interval; a stream moves it on every trade.
 *
 * Returns an unsubscribe that MUST stop the reconnect loop, or the socket
 * resurrects itself after the component unmounts and writes into a destroyed
 * chart.
 */
export function subscribeCandles(
  interval: Interval,
  onCandle: (c: Candle) => void,
  symbol: string = SYMBOL,
): () => void {
  let socket: WebSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let backoff = 500;

  const connect = () => {
    if (stopped) return;
    socket = new WebSocket(
      `${STREAM}/${symbol.toLowerCase()}@kline_${BINANCE_NATIVE.has(interval) ? interval : "1m"}`,
    );

    socket.onopen = () => {
      backoff = 500; // reset only once a connection actually succeeds
    };

    socket.onmessage = (event) => {
      const { k } = JSON.parse(event.data) as KlineMessage;
      onCandle({
        time: k.t / 1000,
        open: +k.o,
        high: +k.h,
        low: +k.l,
        close: +k.c,
        volume: +k.v,
      });
    };

    // A dropped socket looks identical to a frozen market. Always reconnect,
    // backing off so a Binance outage is not hammered.
    socket.onclose = () => {
      if (stopped) return;
      retry = setTimeout(connect, backoff);
      backoff = Math.min(backoff * 2, 15000);
    };
  };

  connect();

  return () => {
    stopped = true;
    if (retry) clearTimeout(retry);
    socket?.close();
  };
}
