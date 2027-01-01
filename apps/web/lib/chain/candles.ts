import type { Candle, Interval } from "../market/types.ts";
import { looksLikeMint } from "./tokens.ts";
import { fresh } from "../cache/fresh.ts";
import { barStart } from "../market/intervals.ts";

/**
 * Candles for a token no exchange has ever listed.
 *
 * THE CHART LIBRARY WAS NEVER THE PROBLEM. cipher draws with
 * lightweight-charts, which is TradingView's own renderer — and so does fomo,
 * whose bundle ships `lightweight-charts.production-v2-*.js`. Same renderer,
 * same options. Every difference between the two charts is data.
 *
 * WHY THIS IS JUPITER AND NOT GECKOTERMINAL, which it was until 16 Sep 2026.
 *
 * GeckoTerminal reported an hourly high of $117.65 for SOL on 14 September.
 * Binance's high that hour was $102.87 and Jupiter's was $103.01 — a 14% move
 * that the largest SOL venue on earth never printed. The bad value appeared
 * identically, to the cent, in three separate pools, so it was one corrupt
 * figure propagating through their records rather than three real trades.
 *
 * Three further things fall out of the switch, and any one of them would have
 * justified it on its own:
 *
 *   ONE REQUEST, NOT TWO. GeckoTerminal charts a POOL, so every cold chart
 *   cost a pool lookup and then the candles — thirty requests a minute of free
 *   tier buying fifteen charts. Jupiter charts a TOKEN.
 *
 *   NO POOL TO CHOOSE. Picking one meant picking the deepest where the mint is
 *   the base, and getting that wrong drew a different coin entirely: SOL's
 *   deepest pool is WOFI/SOL, so depth alone once charted WOFI's price under
 *   the name SOL. That whole class of bug is now unreachable.
 *
 *   ONE VENDOR. The header price, the trigger engine and the chart all read
 *   Jupiter, so they agree by construction instead of by coincidence.
 */

const BASE = "https://datapi.jup.ag/v2/charts";

/**
 * The sizes Jupiter serves itself (probed 22 Dec 2026; anything else is a 400).
 * Used as-is only when the fine series is empty — see candlesFor.
 */
const INTERVAL: Partial<Record<Interval, string>> = {
  "1s": "1_SECOND",
  "15s": "15_SECOND",
  "30s": "30_SECOND",
  "1m": "1_MINUTE",
  "3m": "3_MINUTE",
  "5m": "5_MINUTE",
  "15m": "15_MINUTE",
  "30m": "30_MINUTE",
  "1h": "1_HOUR",
  "2h": "2_HOUR",
  "4h": "4_HOUR",
  "8h": "8_HOUR",
  "12h": "12_HOUR",
  "1d": "1_DAY",
  "1w": "1_WEEK",
  "1M": "1_MONTH",
};

/**
 * WHY EVERY BAR IS FOLDED FROM SMALLER ONES INSTEAD OF ASKED FOR DIRECTLY.
 *
 * Jupiter's own 1-minute candle has the right body and the wrong wick. Aligned
 * against Binance over 300 consecutive minutes of SOL:
 *
 *              jupiter   binance
 *     body      0.0354%   0.0410%     the bodies agree
 *     up wick   0.0658%   0.0103%     6.4x
 *     dn wick   0.0411%   0.0103%     4.0x
 *
 *   median |jupiter close − binance close|  0.0078%
 *   jupiter's high exceeded binance's high on 283 of the 300 minutes
 *
 * So the CLOSES are exact — Jupiter agrees with the largest SOL venue on earth
 * to eight ten-thousandths of a percent — and the extremes are not. The excess
 * is also lopsided: the high runs 0.052% hot while the low runs only 0.026%
 * cold. A genuinely wider market would be symmetric. Lopsided and near-constant
 * means it is structural, and the structure is this: Jupiter's high is the
 * maximum across EVERY pool holding the token, thin ones included. Nobody can
 * trade that number. Routing exists precisely to avoid the pool that printed it.
 *
 * A candle on a trading terminal should describe the price you would have got,
 * so the high and low are taken from the ROUTED price at checkpoints through
 * the bar — the opens and closes of finer candles, which are the same series
 * whose closes match Binance — rather than from the outer edge of the market.
 *
 * Measured the same way, the rebuilt bar lands where it should:
 *
 *              rebuilt   jupiter   binance
 *     wick/body   0.29x     2.98x     0.50x
 *     close       identical to jupiter's, to the digit
 *
 * Slightly tighter than Binance, because a 15-second checkpoint cannot see a
 * spike that began and ended between two checkpoints. That is the honest cost
 * and it is the right direction to err: a missing wick understates, a wick
 * built from a pool you would never route through lies.
 *
 * THE COUNTS ARE CHOSEN SO THIS STAYS ONE REQUEST. Jupiter caps a response at
 * 2000 candles; at the default 300 bars the largest fold asks for 1800.
 */
const FOLD: Record<Interval, { fine: string; per: number; raw?: true }> = {
  /*
   * ONE SECOND IS THE FLOOR, so a 1s bar is Jupiter's own 1s candle, wicks
   * included: there is nothing finer to rebuild it from. The one size where
   * the high and low are the cross-pool extremes described above.
   */
  "1s": { fine: "1_SECOND", per: 1, raw: true },
  "5s": { fine: "1_SECOND", per: 5 },
  "10s": { fine: "1_SECOND", per: 10 },
  "15s": { fine: "1_SECOND", per: 15 },
  "30s": { fine: "15_SECOND", per: 2 },
  "1m": { fine: "15_SECOND", per: 4 },
  "3m": { fine: "1_MINUTE", per: 3 },
  "5m": { fine: "1_MINUTE", per: 5 },
  "15m": { fine: "5_MINUTE", per: 3 },
  "30m": { fine: "5_MINUTE", per: 6 },
  "45m": { fine: "15_MINUTE", per: 3 },
  "1h": { fine: "15_MINUTE", per: 4 },
  "2h": { fine: "30_MINUTE", per: 4 },
  "3h": { fine: "1_HOUR", per: 3 },
  "4h": { fine: "1_HOUR", per: 4 },
  "6h": { fine: "2_HOUR", per: 3 },
  "8h": { fine: "2_HOUR", per: 4 },
  "12h": { fine: "4_HOUR", per: 3 },
  "1d": { fine: "4_HOUR", per: 6 },
  "3d": { fine: "12_HOUR", per: 6 },
  /* Days fold into weeks starting Monday and months starting on the 1st —
     barStart() knows both. 2,000 days is five and a half years of months,
     longer than any memecoin has existed. */
  "1w": { fine: "1_DAY", per: 7 },
  "1M": { fine: "1_DAY", per: 31 },
};

/** Jupiter's ceiling on a single response. */
const MAX_ROWS = 2000;

export class CandleError extends Error {}

/**
 * Upstream said slow down. A different thing from upstream being broken.
 *
 * Its own class because the caller renders them differently: "too many charts
 * at once, try again in a moment" is actionable and true, while "unavailable"
 * reads as the token being broken and sends the user away from something that
 * works fine.
 */
export class RateLimited extends CandleError {}

interface Row {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/**
 * Twenty seconds, and never older. A chart is a property of the market
 * rather than of the viewer, so one answer serves everyone looking at that
 * token — but it is fresh() and not Next's fetch cache, which served the
 * first viewer after a quiet spell a series that ended days ago.
 */
const ROWS_WINDOW_MS = 20_000;

export function rows(mint: string, jupInterval: string, count: number, toMs?: number): Promise<Row[]> {
  return fresh(`rows:${mint}:${jupInterval}:${count}:${toMs ?? "now"}`, ROWS_WINDOW_MS, () =>
    loadRows(mint, jupInterval, count, toMs),
  );
}

async function loadRows(mint: string, jupInterval: string, count: number, toMs?: number): Promise<Row[]> {
  const key = process.env.JUPITER_API_KEY;
  const params = new URLSearchParams({
    interval: jupInterval,
    /* MILLISECONDS. Seconds are accepted and return an empty series — a
       silent wrong answer, which is the worst shape a unit bug can take. */
    to: String(toMs ?? Date.now()),
    candles: String(Math.min(Math.max(count, 1), MAX_ROWS)),
  });

  const res = await fetch(`${BASE}/${mint}?${params}`, {
    headers: key
      ? { Accept: "application/json", "x-api-key": key }
      : { Accept: "application/json" },
    cache: "no-store",
  });

  if (!res.ok) {
    if (res.status === 429) throw new RateLimited("Jupiter charts rate limited");
    throw new CandleError(`Jupiter charts returned ${res.status}`);
  }

  const body = (await res.json()) as { candles?: Row[] };
  return Array.isArray(body.candles) ? body.candles : [];
}

/**
 * Fine rows → bars of `span` seconds.
 *
 * STRICTLY ASCENDING, and the word is load-bearing. lightweight-charts asserts
 * on equal timestamps, not only descending ones:
 *
 *   Assertion failed: data must be asc ordered by time,
 *   index=299, time=1789290840, prev time=1789290840
 *
 * which is a red runtime overlay over the whole terminal, not a bad chart.
 * Bucketing gives uniqueness for free — two rows landing in the same minute
 * become one bar rather than two bars sharing a timestamp — so the guarantee
 * is now a property of the shape instead of a pass that has to remember to run.
 */
function fold(input: Row[], interval: Interval, raw = false): Candle[] {
  const bars = new Map<number, Candle>();

  /* Ascending first: `open` is the FIRST checkpoint of the bar and `close` the
     last, and neither means anything if the rows arrive out of order. */
  const sorted = input
    .filter((r) => Number.isFinite(r?.time) && Number.isFinite(r?.close))
    .sort((a, b) => a.time - b.time);

  for (const r of sorted) {
    const t = barStart(r.time, interval);
    /* The routed price at this checkpoint, at both ends of the fine bar. Its
       own high and low are deliberately ignored — they are the cross-pool
       extremes this whole function exists to leave out — except where the
       row IS the bar (1s), and there is nothing finer to rebuild it from. */
    const lo = raw && Number.isFinite(r.low) ? r.low : Math.min(r.open, r.close);
    const hi = raw && Number.isFinite(r.high) ? r.high : Math.max(r.open, r.close);
    const volume = Number.isFinite(r.volume) ? r.volume : 0;

    const bar = bars.get(t);
    if (!bar) {
      bars.set(t, { time: t, open: r.open, high: hi, low: lo, close: r.close, volume });
      continue;
    }
    bar.high = Math.max(bar.high, hi);
    bar.low = Math.min(bar.low, lo);
    bar.close = r.close;
    /* Dollars, not base units — see the volume note in terminal.tsx. Summed,
       because every fine bar inside this one is disjoint from the others. */
    bar.volume += volume;
  }

  return [...bars.values()].sort((a, b) => a.time - b.time);
}

/**
 * HISTORY, ONE PAGE AT A TIME, BACK TO THE TOKEN'S FIRST TRADE.
 *
 * The chart opens on the newest 300 bars; dragging it left asks for the page
 * before its oldest bar, and the next, until a page comes back empty, which
 * for a memecoin is its launch. Same source, same folding, same routed-price
 * wicks as the newest bars: an older bar is built exactly like a newer one,
 * so the chart does not change character where two pages meet.
 *
 * As many bars as one Jupiter response can fold (2,000 fine rows), so a long
 * history costs as few requests as it can. Only bars that open strictly
 * before `before`: the caller already has that bar, and a repeated timestamp
 * is an assertion failure in the renderer, not a cosmetic glitch.
 */
export async function olderCandlesFor(mint: string, interval: Interval, before: number): Promise<Candle[]> {
  if (!looksLikeMint(mint) || !Number.isFinite(before) || before <= 0) return [];
  const { fine, per, raw } = FOLD[interval];
  const limit = Math.floor(MAX_ROWS / per);
  const toMs = before * 1000;
  /*
   * A FULL PAGE'S OLDEST BAR IS DROPPED. The response is cut at a row count,
   * not at a bar boundary, so the oldest bar may be folded from only its last
   * few rows: the wrong open, a missing wick. It is left for the next page,
   * which ends exactly where this one begins and so holds that bar whole. A
   * page that came back short reached the start of the data, and its oldest
   * bar is the token's first.
   */
  const page = async (jupInterval: string, count: number) => {
    const got = await rows(mint, jupInterval, count, toMs);
    const bars = fold(got, interval, raw).filter((b) => b.time < before);
    return got.length >= count ? bars.slice(1) : bars;
  };

  const folded = await page(fine, limit * per);
  if (folded.length > 0) return folded;
  /* The fine interval may not reach as far back as the coarse one does;
     asked as-is before concluding there is nothing older — where Jupiter
     serves this size at all. */
  const own = INTERVAL[interval];
  return own && own !== fine ? page(own, limit) : [];
}

export async function candlesFor(
  mint: string,
  interval: Interval,
  limit = 300,
): Promise<Candle[]> {
  /* Not a mint means not a Solana market — a Binance pair reaching this far is
     a routing bug, and sending it upstream would only turn it into a 400. */
  if (!looksLikeMint(mint)) return [];

  const { fine, per, raw } = FOLD[interval];

  /*
   * TRIMMED, because `limit * per` fine candles is not `limit` bars.
   *
   * Jupiter emits a fine candle where there was trading, not on every tick of
   * the clock, so on a thin token 1200 fifteen-second candles can reach back
   * ten hours rather than five: BONK folded to 582 bars against a request for
   * 300. Free history is not a gift here — `barSpacing: 9` with a 12-bar right
   * offset frames the recent end either way, so the surplus is invisible and
   * still gets laid out and hit-tested on every redraw. The caller asked for
   * a number; the last `limit` of them are the ones it meant.
   */
  const folded = fold(await rows(mint, fine, limit * per), interval, raw);
  if (folded.length > 0) return folded.slice(-limit);

  /*
   * NOTHING AT THE FINE INTERVAL IS NOT THE SAME AS NOTHING AT ALL. A token
   * minted four minutes ago has no 15-minute history to fold into an hourly
   * bar, and a chart-less token reads to the user as a broken one. Falling
   * back to the interval as asked costs a second request on exactly the tokens
   * where the first returned nothing, and never on a token that is trading.
   *
   * Folding this too — span into span — leaves the timestamps alone and still
   * buys the ascending-and-unique guarantee the renderer asserts on.
   */
  const own = INTERVAL[interval];
  if (!own || own === fine) return [];
  return fold(await rows(mint, own, limit), interval, raw).slice(-limit);
}
