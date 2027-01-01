"use client";

import { CoinMark } from "@/components/trade/coin-mark";
import { notionalForBudget } from "@/lib/account/paper";
import { compactUsd, units, usd } from "@/lib/format";

/**
 * The Ladder example's result, drawn exactly as the terminal's right-hand
 * Positions panel shows it once that trade is taken (2 Jan 2027, the user):
 * the position card first, then its exits in the order the panel lists them,
 * each a copy of the panel's pending card (components/trade/positions.tsx,
 * PendingCard) minus its Cancel button, which has nothing to act on here.
 *
 * Every price comes from the order lines Sana read and the coin's live price,
 * never typed in here, so the cards cannot disagree with the boxes beside them.
 */
type Line = { label: string; value: string };
type Coin = { price: number; cap: number | null; icon: string | null };
type Exit = { kind: "Sell target" | "Sell stop loss"; share: number; times: number };

const TARGET = /sell (\d+)% at ([\d.]+)×/;
const STOP = /sell (\d+)% if it falls (\d+)% below/;

function exitsOf(orders: Line[]): Exit[] {
  return orders.flatMap((o): Exit[] => {
    const t = o.label === "THEN" ? TARGET.exec(o.value) : null;
    if (t) return [{ kind: "Sell target", share: Number(t[1]) / 100, times: Number(t[2]) }];
    const s = o.label === "STOP" ? STOP.exec(o.value) : null;
    if (s) return [{ kind: "Sell stop loss", share: Number(s[1]) / 100, times: 1 - Number(s[2]) / 100 }];
    return [];
  });
}

export function LadderResult({
  position,
  orders,
  coin,
  symbol,
  mint,
  spend,
}: {
  /** The same position card every other example ends in. */
  position: React.ReactNode;
  orders: Line[];
  coin: Coin | null;
  symbol: string;
  mint: string;
  spend: number;
}) {
  const entry = coin?.price ?? null;
  const qty = entry ? notionalForBudget(spend, 0, mint) / entry : null;
  const supply = coin?.cap && coin.price ? coin.cap / coin.price : null;

  return (
    /* Four cards where one used to be: the panel's own card, drawn smaller. */
    <div className="m-ladder flex flex-col gap-1.5">
      {position}
      {exitsOf(orders).map((e, k) => {
        const at = entry === null ? null : entry * e.times;
        const tone = e.kind === "Sell stop loss" ? "down" : "up";
        return (
          <div key={k} className="pnl">
            <div className="pnl__top">
              <div className="pnl__col min-w-0">
                <div className={`pnl__value pnl__kind pnl__kind--${tone}`}>{e.kind}</div>
                <div className="pnl__sub flex items-center gap-1.5">
                  <CoinMark symbol={symbol} icon={coin?.icon ?? null} size={16} />
                  <span className="truncate">
                    {qty === null ? "—" : units(qty * e.share)} {symbol}
                  </span>
                </div>
              </div>
              <div className="pnl__col pnl__col--right">
                <div className="pnl__value">{usd(at)}</div>
                {at !== null && supply !== null && <div className="pnl__sub">{compactUsd(at * supply)} MC</div>}
                <div className="pnl__label">Trigger price</div>
              </div>
            </div>
            <div className="pnl__rule" />
            <div className="pnl__foot">
              <div className="pnl__pair">
                <span className="pnl__label">Now</span>
                <span className="pnl__stack">
                  <span className="pnl__stat">{usd(entry)}</span>
                  {entry !== null && supply !== null && (
                    <span className="pnl__stat pnl__stat--cap">{compactUsd(entry * supply)} MC</span>
                  )}
                </span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
