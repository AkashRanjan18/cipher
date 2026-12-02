import { NextResponse } from "next/server";
import { fetchCandles, isInterval, isMarket, SYMBOL } from "@/lib/market";
import { candlesFor, olderCandlesFor, RateLimited } from "@/lib/chain/candles";
import { looksLikeMint } from "@/lib/chain/tokens";
import { marketByMint } from "@/lib/chain/markets";

/**
 * Candles for one market, from whichever venue actually has them.
 *
 * TWO SOURCES, chosen by what the symbol IS rather than by a flag:
 *
 *   a mint          GeckoTerminal, per-pool OHLCV. This is the whole Solana
 *                   universe — every memecoin, every graduated launch, every
 *                   token no exchange will ever list.
 *   a Binance pair  Binance klines. Fourteen majors with long clean history.
 *
 * The split is temporary and the direction of travel is one-way: once the
 * ledger holds more than one asset, the Binance list stops being the trading
 * universe and becomes what it always was — a nicer history for nine coins
 * that also happen to exist on Solana.
 *
 * Both branches validate before interpolating. Either value lands in an
 * upstream URL, and an unchecked one turns this route into an open proxy.
 */
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const interval = params.get("interval") ?? "1h";
  const symbol = params.get("symbol") ?? SYMBOL;
  /*
   * `before` (unix seconds): a page of OLDER bars, for a chart being dragged
   * left. Absent means the newest bars, exactly as before this existed.
   */
  const beforeRaw = params.get("before");
  const before = beforeRaw === null ? null : Number(beforeRaw);
  if (before !== null && !(Number.isInteger(before) && before > 0)) {
    return NextResponse.json({ error: "bad before" }, { status: 400 });
  }

  if (!isInterval(interval)) {
    return NextResponse.json({ error: "bad interval" }, { status: 400 });
  }

  if (looksLikeMint(symbol)) {
    try {
      if (before !== null) {
        let older = await olderCandlesFor(symbol, interval, before);
        /*
         * PAST THE START OF JUPITER'S HISTORY, A MAJOR CONTINUES ON BINANCE.
         * Jupiter's SOL begins in June 2024; Binance's SOLUSDT runs back to
         * 2020. Only once Jupiter has nothing older, so every bar Jupiter does
         * have stays Jupiter's and the two never interleave.
         */
        const pair = older.length === 0 ? marketByMint(symbol)?.chartPair : null;
        /* The pair comes from cipher's own table (lib/chain/markets.ts), never
           from the request, so it cannot turn this into an open proxy. */
        if (pair) {
          /* Binance counts volume in the coin, Jupiter in dollars; the volume
             bars would jump tenfold where the two meet. Converted at the bar's
             mid price, which is what the dollar figure approximates anyway. */
          older = (await fetchCandles(interval, 1000, pair, before)).map((b) => ({
            ...b,
            volume: b.volume * ((b.open + b.close) / 2),
          }));
        }
        return NextResponse.json({ candles: older });
      }
      const candles = await candlesFor(symbol, interval);
      /*
       * An empty series is a 200, not an error.
       *
       * A token minted a minute ago genuinely has no candles yet, and that is
       * not a failure of anything — the chart should say "no history yet"
       * rather than "something went wrong", because only one of those is true
       * and they lead the user to different actions.
       */
      return NextResponse.json({ candles });
    } catch (e) {
      /*
       * 429 is not 502, and the difference matters to the person looking at
       * it. GeckoTerminal's free tier is thirty requests a minute across the
       * whole deployment and a cold chart costs two, so opening several new
       * tokens quickly hits it. "Too many charts at once" is recoverable by
       * waiting; "unavailable" reads as the token being broken.
       */
      if (e instanceof RateLimited) {
        return NextResponse.json(
          { error: "too many charts at once — try again in a moment", kind: "rateLimited" },
          { status: 429 },
        );
      }
      console.error("[cipher] solana candles failed:", e);
      return NextResponse.json({ error: "upstream unavailable" }, { status: 502 });
    }
  }

  if (!isMarket(symbol)) {
    return NextResponse.json({ error: "unknown market" }, { status: 400 });
  }

  try {
    return NextResponse.json({ candles: await fetchCandles(interval, 1000, symbol, before ?? undefined) });
  } catch {
    return NextResponse.json({ error: "upstream unavailable" }, { status: 502 });
  }
}
