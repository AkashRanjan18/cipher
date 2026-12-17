"use client";

import { useCallback, useEffect, useState } from "react";
import { money } from "@/lib/format";
import { runLiveOrder } from "@/lib/live/run";
import { syncResting } from "@/lib/live/trigger/client";
import type { PositionRow } from "@/lib/live/positions";
import { poll } from "@/components/trade/poll";

/**
 * Real positions: what the wallet holds, its value, and its P&L where cipher
 * knows the cost. Refreshed every 15 seconds and right after each trade
 * (`version` changes). A failed load says so; it is never "no positions".
 */
export function LivePositions({
  wallet,
  token,
  version,
  onTraded,
}: {
  wallet: string;
  token: () => Promise<string | null>;
  version: number;
  onTraded: () => void;
}) {
  const [rows, setRows] = useState<PositionRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selling, setSelling] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const t = await token();
      const res = await fetch("/api/live/positions", { headers: t ? { Authorization: `Bearer ${t}` } : {}, cache: "no-store" });
      const j = (await res.json()) as { positions?: PositionRow[]; error?: string };
      if (!Array.isArray(j.positions)) throw new Error(j.error ?? "no answer");
      setRows(j.positions);
      setError(null);
    } catch (e) {
      setError(`Couldn't read your wallet just now (${(e as Error).message}).`);
    }
  }, [token]);

  useEffect(() => {
    void load();
    const stopPoll = poll(() => void load(), 15_000);
    return () => stopPoll();
  }, [load, version]);

  /*
   * A stop Jupiter fired while the tab was closed is booked here, once a
   * minute, but only if this tab already has a Jupiter session: a
   * background job must never ask the wallet to sign.
   */
  useEffect(() => {
    const run = async () => {
      const r = await syncResting(await token(), wallet, false);
      if (r && r.booked > 0) await load();
    };
    void run();
    const id = setInterval(() => void run(), 60_000);
    return () => clearInterval(id);
  }, [token, wallet, load]);

  async function sellAll(r: PositionRow) {
    if (selling) return;
    setSelling(r.mint);
    const out = await runLiveOrder({
      mint: r.mint,
      label: r.symbol,
      entry: { side: "sell", trigger: null, amount: { kind: "percentOfPosition", value: 100 } },
      exits: [],
      said: `positions: sell all ${r.symbol}`,
      token: await token(),
      wallet,
    });
    setSelling(null);
    setNote(out.text);
    onTraded();
    await load();
  }

  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-line p-2 font-sans text-[13px]">
      <div className="text-ash">Real positions</div>
      {error && <div className="text-down">{error}</div>}
      {rows === null && !error && <div className="text-mute">Loading…</div>}
      {rows !== null && rows.length === 0 && <div className="text-mute">No coins in your wallet yet.</div>}
      {rows?.map((r) => (
        <div key={r.mint} className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-champagne">{r.symbol}</span>
            <span className="text-mute">{r.qty.toLocaleString("en-US", { maximumFractionDigits: 4 })}</span>
          </div>
          <div className="flex flex-col items-end">
            <span className="text-champagne">{r.valueUsd == null ? "—" : money(r.valueUsd)}</span>
            <span className={r.pnlUsd == null ? "text-mute" : r.pnlUsd >= 0 ? "text-up" : "text-down"}>
              {r.pnlUsd == null
                ? "cost unknown"
                : `${r.pnlUsd >= 0 ? "+" : "−"}${money(Math.abs(r.pnlUsd))}${r.pnlPct != null ? ` (${r.pnlPct.toFixed(1)}%)` : ""}`}
            </span>
          </div>
          <button
            disabled={selling !== null}
            onClick={() => void sellAll(r)}
            className="shrink-0 rounded-md border border-line px-2 py-0.5 text-ash hover:text-down disabled:opacity-50"
          >
            {selling === r.mint ? "Selling…" : "Sell all"}
          </button>
        </div>
      ))}
      {note && <div className="text-ash">{note}</div>}
    </div>
  );
}
