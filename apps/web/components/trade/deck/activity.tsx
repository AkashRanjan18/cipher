"use client";

import { useMemo, useState, type ReactNode } from "react";
import { usePaperAccount } from "@/lib/account/store";
import { useTriggers } from "@/lib/triggers/store";
import { compact } from "@/lib/format";
import { Positions } from "../positions";
import { TapeList } from "./trades-tape";

type Tab = "open" | "pending" | "trades" | "holders";

/**
 * The tabs under the chart: Positions, Orders, Holders — all of them about
 * THE COIN ON SCREEN (the user, 23 Dec 2026: "at the bottom I want
 * positions, orders, holders of that particular coin").
 *
 * Thesis and History were dropped from this row on the same instruction.
 * The whole account's positions and history are still on the Profile page
 * and the phone's Positions card, which call <Positions /> unfiltered.
 *
 * Positions first and the default: the first thing a trader looks for under
 * a chart is whether they are in it.
 */
export function Activity({
  mint,
  holders,
  holderCount,
  coin,
}: {
  /** The open coin's mint — a major's too, since positions key on it. */
  mint: string | null;
  /** The Holders table (token-tabs.tsx). Null on a Binance major. */
  holders: ReactNode | null;
  holderCount: number | null;
  /** The coin's name for the Trades tab's empty states. */
  coin: string;
}) {
  const [tab, setTab] = useState<Tab>("open");
  const { account } = usePaperAccount();
  const { armed, waiting } = useTriggers();

  const counts: Record<Tab, string | null> = useMemo(
    () => ({
      open: n(mint && (account.positions[mint]?.qty ?? 0) > 0 ? 1 : 0),
      pending: n([...armed, ...waiting].filter((r) => r.market === mint).length),
      trades: null,
      holders: holderCount ? compact(holderCount) : null,
    }),
    [account.positions, armed, waiting, mint, holderCount],
  );

  /* A Binance major has no holder table or onchain tape behind it, so no
     Holders or Trades tab — each would be a control that does nothing. */
  const tabs: Tab[] = holders ? ["open", "pending", "trades", "holders"] : ["open", "pending"];
  const LABEL: Record<Tab, string> = { open: "Positions", pending: "Orders", trades: "Trades", holders: "Holders" };
  /* Holders open, then a major picked: fall back rather than show nothing. */
  const shown: Tab = tabs.includes(tab) ? tab : "open";

  return (
    <section aria-label="Activity" className="deck-card deck-activity overflow-hidden">
      <div role="tablist" className="deck-tabs flex flex-wrap items-center px-2">
        {tabs.map((k) => (
          <button key={k} role="tab" aria-selected={shown === k} onClick={() => setTab(k)} className="deck-tab">
            {LABEL[k]}
            {counts[k] && <span className="deck-count"> {counts[k]}</span>}
          </button>
        ))}
      </div>

      {shown === "open" && <Positions view="open" mint={mint} />}
      {shown === "pending" && <Positions view="pending" mint={mint} />}
      {shown === "trades" && (
        /* The coin's trades as they land (components/trade/deck/trades-tape.tsx). */
        <div className="deck-trades">
          <div className="deck-tape__head grid">
            <span>Time</span>
            <span className="text-right">Amount</span>
            <span className="text-right">Wallet</span>
          </div>
          <div className="deck-trades__rows overflow-y-auto">
            <TapeList mint={mint} coin={coin} />
          </div>
          <p className="deck-tape__foot">Every row is a real swap. New ones show the moment they land; the wallet and transaction link follow seconds later.</p>
        </div>
      )}
      {shown === "holders" && holders && <div className="deck-holders">{holders}</div>}
    </section>
  );
}

function n(x: number): string | null {
  return x > 0 ? String(x) : null;
}
