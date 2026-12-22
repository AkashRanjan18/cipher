/**
 * Market concepts shared between the app and anything that runs beside it.
 *
 * `Interval` lived in apps/web/lib/market/types.ts, which was right until the
 * Intent union needed it — packages/shared cannot import upward from an app,
 * and duplicating a closed union in two places is how the two versions
 * silently diverge.
 */

/**
 * Chart intervals the UI offers.
 *
 * A closed union, not a string, because these map to a specific
 * (timeframe, aggregate) pair upstream — GeckoTerminal has no "4h" endpoint,
 * it has "hour" aggregated by 4. Letting a component pass an arbitrary string
 * would push that translation into the UI.
 */
/*
 * Every bar size TradingView offers, 1 second to 1 month (user's call, 22 Dec
 * 2026). Jupiter serves eleven of them natively; the rest are folded from a
 * finer one in lib/chain/candles.ts, so every button has real bars behind it.
 */
export const INTERVALS = [
  "1s", "5s", "10s", "15s", "30s",
  "1m", "3m", "5m", "15m", "30m", "45m",
  "1h", "2h", "3h", "4h", "6h", "8h", "12h",
  "1d", "3d", "1w", "1M",
] as const;

export type Interval = (typeof INTERVALS)[number];

/**
 * What a paper account opens with.
 *
 * $10,000 as of 17 Sep 2026, on the user's instruction. It was briefly zero
 * earlier the same day — the terminal opened as an empty account and every
 * buy refused with "that needs $X and you have $0.00", which is honest and
 * makes the product impossible to look at. A funded paper account is the
 * demo; the money being fake is the only fiction in it.
 *
 * TYPED `number`, NOT ITS OWN VALUE. As a bare literal TypeScript narrows the
 * constant to `10000`, and the header's own `OPENING_DEPOSIT === 0` check —
 * which decides between "Wipe to $0?" and "Wipe to $10k?" — became a
 * comparison between two literals with no overlap and failed to compile. A
 * tunable constant whose type changes when you tune it is not tunable.
 *
 * IT LIVES HERE BECAUSE IT WAS DEFINED TWICE. `lib/db/accounts.ts` had its own
 * copy carrying the comment "mirrored from the client store", which is the
 * shape of a bug rather than a mirror — change one and the server opens an
 * account at a balance the browser does not believe in, and the two halves
 * disagree about how much money someone has. Shared is the one place both a
 * client component and a server route can import from without one of them
 * dragging in the other's dependencies.
 */
export const OPENING_DEPOSIT: number = 10_000;
