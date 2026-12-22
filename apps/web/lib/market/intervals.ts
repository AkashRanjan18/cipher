/* Type-only: the node test runner does not strip types inside node_modules,
   where the workspace package resolves, so a value import from it would not
   load under `npm test`. The order is this table's own key order. */
import type { Interval } from "@cipher/shared";

/**
 * What each bar size IS: how long it lasts, what it is called on a button, and
 * where a bar of it starts.
 *
 * One table so the fetch, the live fold, the trader marks and the picker all
 * agree on where a bar begins. They used to each multiply by a span of
 * seconds, which is right for every size until a week (the epoch began on a
 * Thursday) and a month (which has no fixed length).
 */

export type IntervalGroup = "Seconds" | "Minutes" | "Hours" | "Days";

interface Meta {
  /** Nominal length. Exact for everything but a month, where it only sizes polls. */
  seconds: number;
  /** As TradingView writes it on the button. */
  label: string;
  group: IntervalGroup;
}

const M = 60;
const H = 3_600;
const D = 86_400;

export const INTERVAL_META: Record<Interval, Meta> = {
  "1s": { seconds: 1, label: "1s", group: "Seconds" },
  "5s": { seconds: 5, label: "5s", group: "Seconds" },
  "10s": { seconds: 10, label: "10s", group: "Seconds" },
  "15s": { seconds: 15, label: "15s", group: "Seconds" },
  "30s": { seconds: 30, label: "30s", group: "Seconds" },
  "1m": { seconds: M, label: "1m", group: "Minutes" },
  "3m": { seconds: 3 * M, label: "3m", group: "Minutes" },
  "5m": { seconds: 5 * M, label: "5m", group: "Minutes" },
  "15m": { seconds: 15 * M, label: "15m", group: "Minutes" },
  "30m": { seconds: 30 * M, label: "30m", group: "Minutes" },
  "45m": { seconds: 45 * M, label: "45m", group: "Minutes" },
  "1h": { seconds: H, label: "1h", group: "Hours" },
  "2h": { seconds: 2 * H, label: "2h", group: "Hours" },
  "3h": { seconds: 3 * H, label: "3h", group: "Hours" },
  "4h": { seconds: 4 * H, label: "4h", group: "Hours" },
  "6h": { seconds: 6 * H, label: "6h", group: "Hours" },
  "8h": { seconds: 8 * H, label: "8h", group: "Hours" },
  "12h": { seconds: 12 * H, label: "12h", group: "Hours" },
  "1d": { seconds: D, label: "1D", group: "Days" },
  "3d": { seconds: 3 * D, label: "3D", group: "Days" },
  "1w": { seconds: 7 * D, label: "1W", group: "Days" },
  "1M": { seconds: 30 * D, label: "1M", group: "Days" },
};

export const INTERVAL_ORDER = Object.keys(INTERVAL_META) as Interval[];

/** The row of buttons always on show; the rest live in the dropdown. */
export const QUICK_INTERVALS: readonly Interval[] = ["1s", "1m", "5m", "15m", "1h", "4h", "1d"];

export function intervalSeconds(interval: Interval): number {
  return INTERVAL_META[interval].seconds;
}

export function isInterval(v: string): v is Interval {
  return Object.prototype.hasOwnProperty.call(INTERVAL_META, v);
}

/** 1970-01-05 00:00 UTC, the first Monday after the epoch. */
const FIRST_MONDAY = 4 * D;

/**
 * The start of the bar holding `t` (unix seconds, UTC).
 *
 * Weeks start on Monday, as on TradingView and Binance; a plain floor by
 * 604,800 seconds would start them on Thursday. Months start on the 1st.
 */
export function barStart(t: number, interval: Interval): number {
  if (interval === "1M") {
    const d = new Date(t * 1000);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
  }
  const span = INTERVAL_META[interval].seconds;
  if (interval === "1w") return Math.floor((t - FIRST_MONDAY) / span) * span + FIRST_MONDAY;
  return Math.floor(t / span) * span;
}
