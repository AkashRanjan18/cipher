/**
 * The sentences the homepage types, and exactly what Sana's reader makes of
 * each one.
 *
 * The answers are written out rather than computed in the browser, so the
 * homepage does not ship the whole compiler. The test beside this file runs
 * every sentence through the real compile() and readback() and fails if the
 * page and the product ever disagree. That is the guarantee the old reel did
 * not have: it showed "−10%" and "2×", typographic characters the reader
 * drops (found 19 Dec 2026), so a visitor copying a line from the homepage
 * got a buy with no stop.
 *
 * Only plain ASCII here, for the same reason.
 */
export interface Example {
  /** What a trader types. */
  say: string;
  /** Short name for the chip under the console. */
  name: string;
  /** compile() + readback(), label and value, in order. */
  orders: { label: string; value: string }[];
}

export const EXAMPLES: Example[] = [
  {
    name: "Buy with exits",
    say: "buy $200 of BONK, stop at -20%, sell half at 2x",
    orders: [
      { label: "BUY", value: "$200 of BONK" },
      { label: "THEN", value: "sell 50% at 2× your entry" },
      { label: "STOP", value: "sell 100% if it falls 20% below your entry" },
    ],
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
  },
  {
    name: "Limit buy",
    say: "buy $300 of WIF if it drops to $1.20",
    orders: [
      { label: "BUY", value: "$300 of WIF" },
      { label: "WHEN", value: "it reaches $1.20" },
      { label: "AFTER", value: "nothing" },
    ],
  },
  {
    name: "Trailing stop",
    say: "buy $250 of JUP and trail 15%",
    orders: [
      { label: "BUY", value: "$250 of JUP" },
      { label: "STOP", value: "sell 100% if it falls 15% from its high" },
    ],
  },
  {
    name: "Simple stop",
    say: "buy $500 of SOL and stop it at -10%",
    orders: [
      { label: "BUY", value: "$500 of SOL" },
      { label: "STOP", value: "sell 100% if it falls 10% below your entry" },
    ],
  },
];
