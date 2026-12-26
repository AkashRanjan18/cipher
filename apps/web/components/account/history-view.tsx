"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLiveToken } from "@/lib/auth/use-live-token";
import { fetchHistory, solscanTx, type HistoryItem } from "@/lib/wallet/client";
import { sol } from "@/lib/wallet/transfer";
import { useTokenMeta } from "@/components/trade/use-token-meta";
import { AccountPage, Coin, coinSymbol } from "./page-shell";

/**
 * /history: every transaction on the wallet, read from Solana.
 * Paper trades are not on the chain, so they are on your profile instead.
 */
type Tab = "all" | "trades" | "in" | "out";
const TABS: [Tab, string][] = [
  ["all", "All"],
  ["trades", "Trades"],
  ["in", "Deposits"],
  ["out", "Withdrawals"],
];
const SPANS: [string, number | null][] = [
  ["24h", 86_400],
  ["7d", 7 * 86_400],
  ["30d", 30 * 86_400],
  ["All", null],
];

function inTab(i: HistoryItem, tab: Tab): boolean {
  if (tab === "all") return true;
  if (tab === "trades") return i.kind === "trade";
  if (tab === "in") return i.kind === "deposit" || i.kind === "received";
  return i.kind === "withdrawal" || i.kind === "sent";
}

function ago(at: number | null): string {
  if (at == null) return "";
  const s = Math.max(0, Date.now() / 1000 - at);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86_400) return `${Math.round(s / 3600)}h ago`;
  if (s < 30 * 86_400) return `${Math.round(s / 86_400)}d ago`;
  return new Date(at * 1000).toLocaleDateString();
}

function qty(amount: string, decimals: number): string {
  const n = Math.abs(Number(amount)) / 10 ** decimals;
  return n >= 1000 ? n.toLocaleString(undefined, { maximumFractionDigits: 0 }) : n.toLocaleString(undefined, { maximumSignificantDigits: 5 });
}

const LABEL: Record<HistoryItem["kind"], string> = {
  deposit: "Deposit",
  withdrawal: "Withdrawal",
  trade: "Trade",
  received: "Received",
  sent: "Sent",
  failed: "Failed",
};

export function HistoryView() {
  return (
    <AccountPage title="History" sub="Everything that moved in and out of your wallet, read from Solana.">
      {() => <HistoryList />}
    </AccountPage>
  );
}

function HistoryList() {
  const liveToken = useLiveToken();
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<Tab>("all");
  const [span, setSpan] = useState<number | null>(null);

  const load = useCallback(
    async (before?: string) => {
      setLoading(true);
      const r = await fetchHistory(await liveToken(), before);
      setLoading(false);
      if (!r) return setFailed(true);
      setFailed(false);
      setItems((was) => (before && was ? [...was, ...r.items] : r.items));
      setNext(r.next);
    },
    [liveToken],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const mints = useMemo(() => [...new Set((items ?? []).flatMap((i) => i.tokens.map((t) => t.mint)))], [items]);
  const meta = useTokenMeta(mints);
  const now = Date.now() / 1000;
  const shown = (items ?? []).filter((i) => inTab(i, tab) && (span == null || (i.at != null && now - i.at <= span)));

  return (
    <div className="rounded-2xl border border-line bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-3 py-2.5">
        <div className="flex gap-1">
          {TABS.map(([k, l]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`rounded-full px-3 py-1 font-sans text-[12px] font-bold transition-colors ${tab === k ? "bg-slate text-champagne" : "text-ash hover:text-champagne"}`}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="flex gap-1">
          {SPANS.map(([l, v]) => (
            <button
              key={l}
              onClick={() => setSpan(v)}
              className={`rounded-md px-2 py-0.5 font-sans text-[11px] font-bold ${span === v ? "text-champagne" : "text-mute hover:text-ash"}`}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {items == null && !failed ? (
        <p className="px-4 py-8 text-center font-sans text-[12px] text-mute">Reading your wallet from Solana…</p>
      ) : failed && items == null ? (
        <div className="px-4 py-8 text-center">
          <p className="font-sans text-[12px] text-down">Couldn&rsquo;t read your history from Solana.</p>
          <button onClick={() => load()} className="mt-2 font-sans text-[12px] font-bold text-action hover:underline">
            Try again
          </button>
        </div>
      ) : shown.length === 0 ? (
        <p className="px-4 py-8 text-center font-sans text-[12px] leading-relaxed text-ash">
          {items && items.length > 0
            ? "Nothing here for this filter."
            : "Nothing yet. Your deposits, withdrawals and real trades will show here. Paper trades are on your profile."}
        </p>
      ) : (
        <ul className="divide-y divide-hairline">
          {shown.map((i) => (
            <Row key={i.signature} item={i} meta={meta} />
          ))}
        </ul>
      )}

      {next && (
        <div className="border-t border-hairline p-3 text-center">
          <button
            onClick={() => load(next)}
            disabled={loading}
            className="font-sans text-[12px] font-bold text-action hover:underline disabled:text-mute"
          >
            {loading ? "Loading…" : "Load older"}
          </button>
        </div>
      )}
    </div>
  );
}

function Row({ item, meta }: { item: HistoryItem; meta: ReturnType<typeof useTokenMeta> }) {
  const solPart = item.lamports !== 0 ? `${item.lamports > 0 ? "+" : "−"}${sol(Math.abs(item.lamports))} SOL` : null;
  const coinParts = item.tokens.map(
    (t) => `${t.amount.startsWith("-") ? "−" : "+"}${qty(t.amount, t.decimals)} ${coinSymbol(t.mint, meta[t.mint])}`,
  );
  const first = item.tokens[0]?.mint;
  return (
    <li className="flex items-center gap-3 px-3 py-2.5">
      {first ? (
        <Coin mint={first} meta={meta[first]} size={30} />
      ) : (
        <span className="grid size-[30px] shrink-0 place-items-center rounded-full bg-slate font-sans text-[13px] text-ash">
          {item.kind === "deposit" ? "↓" : item.kind === "withdrawal" ? "↑" : "·"}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className={`font-sans text-[12.5px] font-bold ${item.kind === "failed" ? "text-down" : "text-champagne"}`}>
          {LABEL[item.kind]}
          {item.kind === "trade" && first && <span className="font-normal text-ash"> · {coinSymbol(first, meta[first])}</span>}
        </div>
        <div className="truncate font-mono text-[11px] text-ash" data-private>
          {[solPart, ...coinParts].filter(Boolean).join("  ·  ") || "No change"}
        </div>
      </div>
      <div className="shrink-0 text-right">
        <div className="font-sans text-[11px] text-mute">{ago(item.at)}</div>
        <a href={solscanTx(item.signature)} target="_blank" rel="noreferrer" className="font-sans text-[11px] font-bold text-action hover:underline">
          Solscan ↗
        </a>
      </div>
    </li>
  );
}
