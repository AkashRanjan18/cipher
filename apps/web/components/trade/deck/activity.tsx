"use client";

import { useMemo, useState, type ReactNode } from "react";
import { usePaperAccount } from "@/lib/account/store";
import { useTriggers } from "@/lib/triggers/store";
import { compact } from "@/lib/format";
import { Positions } from "../positions";

type Tab = "open" | "pending" | "holders";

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
}: {
  /** The open coin's mint — a major's too, since positions key on it. */
  mint: string | null;
  /** The Holders table (token-tabs.tsx). Null on a Binance major. */
  holders: ReactNode | null;
  holderCount: number | null;
}) {
  const [tab, setTab] = useState<Tab>("open");
  const { account } = usePaperAccount();
  const { armed, waiting } = useTriggers();

  const counts: Record<Tab, string | null> = useMemo(
    () => ({
      open: n(mint && (account.positions[mint]?.qty ?? 0) > 0 ? 1 : 0),
      pending: n([...armed, ...waiting].filter((r) => r.market === mint).length),
      holders: holderCount ? compact(holderCount) : null,
    }),
    [account.positions, armed, waiting, mint, holderCount],
  );

  /* A Binance major has no holder table behind it, so no Holders tab —
     it would be a control that does nothing. */
  const tabs: Tab[] = holders ? ["open", "pending", "holders"] : ["open", "pending"];
  const LABEL: Record<Tab, string> = { open: "Positions", pending: "Orders", holders: "Holders" };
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
      {shown === "holders" && holders && <div className="deck-holders">{holders}</div>}
    </section>
  );
}

function n(x: number): string | null {
  return x > 0 ? String(x) : null;
}
