import { feeFor, notionalForBudget } from "../account/paper.ts";

/**
 * One trade from buy to exit, for the homepage's scrolling chart.
 *
 *   "buy $200 of BONK, stop at -20%, sell half at 2x"
 *
 * The price path is DRAWN, and the page says so: a dip that does not reach
 * the stop, a double, then a crash through it. The money is not drawn. Every
 * figure comes from the sentence, the path and cipher's real fee schedule.
 *
 * The coin ends below where it started on purpose. A path that only went up
 * would be an advert for the coin; this one is about the orders.
 */
export const SPEND = 200;
export const TARGET = 2;
export const STOP = 0.8;

/** [how far along, price as a multiple of the entry] */
const PATH: [number, number][] = [
  [0, 1], [0.04, 1.06], [0.08, 1.01], [0.12, 1.05], [0.16, 0.96], [0.2, 0.98], [0.24, 0.88], [0.28, 0.93],
  [0.32, 1.04], [0.36, 1.0], [0.4, 1.24], [0.44, 1.17], [0.48, 1.46], [0.51, 1.38], [0.56, 1.78], [0.58, 1.72],
  [0.62, 2.0], [0.65, 2.22], [0.68, 2.12], [0.72, 2.44], [0.75, 2.28], [0.78, 2.36], [0.81, 1.82], [0.83, 1.94],
  [0.87, 1.34], [0.89, 1.42], [0.93, 0.8], [0.96, 0.7], [0.98, 0.73], [1, 0.64],
];
/** When each order fills. */
export const SOLD_HALF = 0.62;
export const STOPPED = 0.93;

export function priceAt(p: number): number {
  const x = Math.min(1, Math.max(0, p));
  for (let k = 1; k < PATH.length; k++) {
    const [x1, y1] = PATH[k];
    if (x > x1) continue;
    const [x0, y0] = PATH[k - 1];
    return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return PATH[PATH.length - 1][1];
}

/** The path up to p, ending exactly at p. */
export function pathTo(p: number): [number, number][] {
  return [...PATH.filter(([x]) => x < p), [p, priceAt(p)]];
}

export interface Ledger {
  price: number;
  /** Dollars of the coin still held. */
  holding: number;
  /** Dollars already back in the account, after the fee on each sale. */
  banked: number;
  total: number;
  /** Against the $200 spent. */
  profit: number;
}

export function ledgerAt(p: number): Ledger {
  const price = priceAt(p);
  const put = notionalForBudget(SPEND);
  const sale = (gross: number) => gross - feeFor(gross);
  const half = put / 2;
  let holding = put * price;
  let banked = 0;
  if (p >= SOLD_HALF) {
    banked += sale(half * TARGET);
    holding = half * price;
  }
  if (p >= STOPPED) {
    banked += sale(half * STOP);
    holding = 0;
  }
  const total = holding + banked;
  return { price, holding, banked, total, profit: total - SPEND };
}
