/**
 * The five order types on the homepage's first screen: the sentence, and
 * exactly what Sana's reader makes of it.
 *
 * Written out rather than computed in the browser so the page does not ship
 * the compiler; __tests__/flows.test.ts runs every one through the real
 * compile() and readback() and fails if the page and the product disagree.
 *
 * NO PRICES IN THE SENTENCES. An earlier example said "buy WIF if it drops
 * to $1.20" and WIF is now $0.12, so it read as nonsense. A percentage is
 * still right next year.
 *
 * There is no "stop limit" here because cipher has none: Sana reads those
 * words as an ordinary stop loss (checked 20 Dec 2026).
 */
export interface Flow {
  name: string;
  say: string;
  orders: { label: string; value: string }[];
  coin: { symbol: string; mint: string };
  /** Dollars spent, fee inside. */
  usd: number;
  /** A limit buy waits this far under today's price. "{limit}" in an order
      line is that price, filled in on the page from the live one. */
  dropPct?: number;
}

const SOL = { symbol: "SOL", mint: "So11111111111111111111111111111111111111112" };

export const FLOWS: Flow[] = [
  {
    name: "Limit buy",
    say: "buy $300 of WIF if it drops 10%, stop at -15%",
    orders: [
      { label: "BUY", value: "$300 of WIF" },
      { label: "WHEN", value: "it reaches {limit}" },
      { label: "STOP", value: "sell 100% if it falls 15% below your entry" },
    ],
    coin: { symbol: "WIF", mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm" },
    usd: 300,
    dropPct: 10,
  },
  {
    name: "Ladder",
    say: "buy $1000 of SOL, sell 25% at 2x, 25% at 3x, stop the rest at -15%",
    orders: [
      { label: "BUY", value: "$1K of SOL" },
      { label: "THEN", value: "sell 25% at 2× your entry" },
      { label: "THEN", value: "sell 25% at 3× your entry" },
      { label: "STOP", value: "sell 50% if it falls 15% below your entry" },
    ],
    coin: SOL,
    usd: 1000,
  },
  {
    name: "Stop loss",
    say: "buy $500 of SOL and stop it at -10%",
    orders: [
      { label: "BUY", value: "$500 of SOL" },
      { label: "STOP", value: "sell 100% if it falls 10% below your entry" },
    ],
    coin: SOL,
    usd: 500,
  },
  {
    name: "Trailing stop",
    say: "buy $250 of JUP and trail 15%",
    orders: [
      { label: "BUY", value: "$250 of JUP" },
      { label: "STOP", value: "sell 100% if it falls 15% from its high" },
    ],
    coin: { symbol: "JUP", mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" },
    usd: 250,
  },
  {
    name: "Take profit",
    say: "buy $200 of BONK, stop at -20%, sell half at 2x",
    orders: [
      { label: "BUY", value: "$200 of BONK" },
      { label: "THEN", value: "sell 50% at 2× your entry" },
      { label: "STOP", value: "sell 100% if it falls 20% below your entry" },
    ],
    coin: { symbol: "BONK", mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
    usd: 200,
  },
];
