"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { usePaperAccount } from "@/lib/account/store";
import { roundTrips } from "@/lib/account/roundtrips";
import { useTriggers } from "@/lib/triggers/store";
import { useLiveToken } from "@/lib/auth/use-live-token";
import { follow } from "@/lib/social/client";
import { thesisRows } from "@/lib/social/thesis";
import { compact, money, usd } from "@/lib/format";
import { Avatar } from "../avatar";
import { Positions } from "../positions";
import type { CoinTrade } from "./use-coin-feed";

type Tab = "thesis" | "holders" | "open" | "pending" | "closed";

/**
 * The tabs under the chart (21 Dec 2026, the user's design): Thesis, Holders,
 * Positions, Orders, History.
 *
 * THESIS is cipher's own traders in this coin — real fills, real sentences,
 * through lib/social/thesis.ts. The design's version had four invented people
 * with invented P&L, which CLAUDE.md rules out; on a quiet coin this tab says
 * nobody has traded it here yet, and that is the truth.
 *
 * The design's "Copy · soon" button is left out: copy trading is not built,
 * and a disabled button is a control that does nothing.
 */
export function Activity({
  coin,
  price,
  holders,
  holderCount,
  feed,
  onFollowed,
}: {
  coin: string;
  price: number | undefined;
  /** The Holders table, already built (token-tabs.tsx). */
  holders: ReactNode;
  holderCount: number | null;
  feed: CoinTrade[] | null;
  onFollowed: () => void;
}) {
  const [tab, setTab] = useState<Tab>("thesis");
  const [onlyFollowing, setOnlyFollowing] = useState(false);
  const { account } = usePaperAccount();
  const { armed, waiting } = useTriggers();

  const rows = useMemo(() => thesisRows(feed ?? []), [feed]);
  const shown = onlyFollowing ? rows.filter((r) => r.following) : rows;

  const counts: Record<Tab, string | null> = {
    thesis: rows.length > 0 ? String(rows.length) : null,
    holders: holderCount ? compact(holderCount) : null,
    open: n(Object.values(account.positions).filter((p) => p.qty > 0).length),
    pending: n(armed.length + waiting.length),
    closed: n(roundTrips(account.fills).length),
  };
  const LABEL: Record<Tab, string> = {
    thesis: "Thesis",
    holders: "Holders",
    open: "Positions",
    pending: "Orders",
    closed: "History",
  };

  return (
    <section aria-label="Activity" className="deck-card deck-activity overflow-hidden">
      <div role="tablist" className="deck-tabs flex flex-wrap items-center px-2">
        {(Object.keys(LABEL) as Tab[]).map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className="deck-tab">
            {LABEL[k]}
            {counts[k] && <span className="deck-count"> {counts[k]}</span>}
          </button>
        ))}
        {tab === "thesis" && (
          <label className="ml-auto inline-flex items-center gap-2 px-2 text-[13px] text-(--d-muted)">
            <input type="checkbox" checked={onlyFollowing} onChange={(e) => setOnlyFollowing(e.target.checked)} />
            Following only
          </label>
        )}
      </div>

      {tab === "thesis" && (
        <Thesis rows={shown} price={price} coin={coin} failed={feed === null} filtered={onlyFollowing} onFollowed={onFollowed} />
      )}
      {tab === "holders" && <div className="deck-holders">{holders}</div>}
      {tab === "open" && <Positions view="open" />}
      {tab === "pending" && <Positions view="pending" />}
      {tab === "closed" && <Positions view="closed" />}
    </section>
  );
}

function n(x: number): string | null {
  return x > 0 ? String(x) : null;
}

function Thesis({
  rows,
  price,
  coin,
  failed,
  filtered,
  onFollowed,
}: {
  rows: ReturnType<typeof thesisRows>;
  price: number | undefined;
  coin: string;
  failed: boolean;
  filtered: boolean;
  onFollowed: () => void;
}) {
  const liveToken = useLiveToken();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (failed) return <p className="deck-empty">Couldn&apos;t load traders. Trying again shortly.</p>;
  if (rows.length === 0)
    return (
      <p className="deck-empty">
        {filtered
          ? `Nobody you follow has traded ${coin} on cipher yet.`
          : `Nobody has traded ${coin} on cipher yet. Traders who do appear here with their position, P&L and the sentence they traded with.`}
      </p>
    );

  async function toggle(handle: string, on: boolean) {
    setBusy(handle);
    const e = await follow(await liveToken(), handle, on);
    setError(e);
    setBusy(null);
    if (!e) onFollowed();
  }

  return (
    <div className="overflow-x-auto">
      {error && <p className="deck-empty !py-2 text-(--d-down)">{error}</p>}
      <table className="deck-table min-w-[860px]">
        <thead>
          <tr>
            <th className="w-[19%]">Trader</th>
            <th className="w-[10%]">Position</th>
            <th className="w-[10%]">PnL</th>
            <th className="w-[12%]">Avg. entry</th>
            <th>Thesis</th>
            <th className="w-[96px]"><span className="sr-only">Follow</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const worth = r.held !== null && price ? r.held * price : null;
            const pnl =
              r.realisedUsd === null
                ? null
                : r.realisedUsd + (r.held && r.avgEntry !== null && price ? r.held * (price - r.avgEntry) : 0);
            return (
              <tr key={r.handle}>
                <th scope="row">
                  <Link href={`/u/${r.handle}`} className="flex items-center gap-2.5 font-medium">
                    <Avatar who={r.handle} size={28} />@{r.handle}
                  </Link>
                </th>
                <td className="font-mono">{worth === null ? "hidden" : money(worth)}</td>
                <td className={`font-mono ${pnl === null ? "" : pnl >= 0 ? "text-(--d-up)" : "text-(--d-down)"}`}>
                  {pnl === null ? "hidden" : `${pnl >= 0 ? "+" : "−"}${money(Math.abs(pnl))}`}
                </td>
                <td className="font-mono text-(--d-muted)">{r.avgEntry === null ? "—" : usd(r.avgEntry)}</td>
                <td className="whitespace-normal text-(--d-text2)">{r.sentence ? `“${r.sentence}”` : "—"}</td>
                <td>
                  <button
                    onClick={() => void toggle(r.handle, !r.following)}
                    disabled={busy === r.handle}
                    className="deck-btn"
                  >
                    {r.following ? "Following" : "Follow"}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
