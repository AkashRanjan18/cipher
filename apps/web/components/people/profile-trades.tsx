"use client";

import Link from "next/link";
import { useState } from "react";
import { CoinMark } from "@/components/trade/coin-mark";
import type { TokenMeta } from "@/components/trade/use-token-meta";
import { marketByMint } from "@/lib/chain/markets";
import { money } from "@/lib/format";
import { agoLabel, type Trader } from "@/lib/people/types";
import { NUM, signed, tone } from "./bits";
import { ChevronIcon } from "./icons";
import { PositionPod } from "./position-pod";
import { TraderTimeline } from "./trader-timeline";

/**
 * THE TRADES TAB: what they hold, what they closed, and every fill.
 *
 *   Positions (n)   Closed (n)   Timeline   Transactions   [All|Tokens|Perps]
 *
 * Timeline (27 Dec 2026): every buy, sell, closed position and milestone on
 * one thread, closed positions as pods (trader-timeline.tsx). Transactions
 * is the plain list of fills.
 *
 * The user's list, 27 Dec 2026. The kind filter belongs to Positions only.
 * Show dust was removed on the user's instruction the same day.
 *
 * Perps: cipher trades spot only today, so the Perps filter answers with a
 * sentence saying so instead of an empty table that looks like a bug.
 */

type Meta = Record<string, TokenMeta>;
type View = "positions" | "closed" | "timeline" | "tx";
type Kind = "all" | "token" | "perp";

export function TradesTab({ t, meta }: { t: Trader; meta: Meta }) {
  const [view, setView] = useState<View>("positions");
  const [kind, setKind] = useState<Kind>("all");

  const shown = t.positions.filter((p) => kind === "all" || p.kind === kind);
  const priced = shown.filter((p) => p.valueUsd !== null);
  const value = priced.reduce((s, p) => s + (p.valueUsd ?? 0), 0);
  const open = priced.reduce((s, p) => s + (p.valueUsd ?? 0) - p.investedUsd, 0);

  return (
    <div className="overflow-hidden rounded-[16px] border border-line bg-panel">
      <div className="flex flex-col gap-3 border-b border-hairline px-4 pt-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="-mb-px flex gap-5 overflow-x-auto">
          {(
            [
              ["positions", `Positions (${t.positions.length})`],
              ["closed", `Closed (${t.closed.length})`],
              ["timeline", "Timeline"],
              ["tx", "Transactions"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setView(k)}
              className={`shrink-0 border-b-2 pb-3 text-[14px] font-semibold transition-colors ${
                view === k ? "border-champagne text-champagne" : "border-transparent text-ash hover:text-champagne"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {view === "positions" && (
          <div className="flex items-center gap-3 pb-3">
            <div className="flex rounded-full border border-line p-0.5 text-[12px]">
              {(
                [
                  ["all", "All"],
                  ["token", "Tokens"],
                  ["perp", "Perps"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => setKind(k)}
                  className={`min-h-[26px] rounded-full px-3 transition-colors ${kind === k ? "bg-slate font-semibold text-champagne" : "text-ash hover:text-champagne"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {view === "positions" &&
        (kind === "perp" ? (
          <Empty text="No perps. Cipher trades spot coins only for now." />
        ) : shown.length === 0 ? (
          <Empty text="Not holding anything right now." />
        ) : (
          <>
            {priced.length > 0 && (
              <div className="flex gap-8 border-b border-hairline px-4 py-3.5 sm:px-5">
                <Fig label="Holding" value={`$${Math.round(value).toLocaleString("en-US")}`} />
                <Fig label="Open profit" value={signed(open)} cls={tone(open)} />
              </div>
            )}
            <Head cols={["Coin", "Value", "Invested", "Profit"]} />
            <ul>
              {shown.map((p) => {
                const pnl = p.valueUsd === null ? null : p.valueUsd - p.investedUsd;
                const pct = pnl === null || p.investedUsd <= 0 ? null : (pnl / p.investedUsd) * 100;
                return (
                  <Row key={p.mint} mint={p.mint}>
                    <Coin mint={p.mint} symbol={p.symbol} meta={meta} sub={meta[p.mint]?.name} />
                    <span className={`${NUM} text-right text-[14px] text-champagne`}>{p.valueUsd === null ? "—" : money(p.valueUsd)}</span>
                    <span className={`${NUM} hidden text-right text-[14px] text-ash sm:block`}>{money(p.investedUsd)}</span>
                    <Pnl usd={pnl} pct={pct} />
                  </Row>
                );
              })}
            </ul>
          </>
        ))}

      {view === "closed" &&
        (t.closed.length === 0 ? (
          <Empty text="No closed positions yet." />
        ) : (
          <>
            <ClosedSummary t={t} />
            {/* One pod per position, however many fills built it. */}
            <div className="grid gap-3 p-3 sm:grid-cols-2 sm:p-4">
              {t.closed.map((c) => (
                <div key={c.id}>
                  <PositionPod
                    mint={c.mint}
                    symbol={c.symbol}
                    inUsd={c.investedUsd}
                    outUsd={c.returnedUsd}
                    buys={c.buys}
                    sells={c.sells}
                    holdMin={c.holdMin}
                    meta={meta[c.mint]}
                  />
                  <p className="mt-1.5 pl-1 text-[11.5px] text-mute">Closed {agoLabel(c.agoMin)}</p>
                </div>
              ))}
            </div>
          </>
        ))}

      {view === "timeline" && <TraderTimeline t={t} meta={meta} />}

      {view === "tx" &&
        (t.recent.length === 0 ? (
          <Empty text="No transactions yet." />
        ) : (
          <>
            <Head cols={["Coin", "Amount", "Result", "When"]} />
            <ul>
              {t.recent.map((r) => (
                <Row key={r.id} mint={r.mint}>
                  <span className="flex min-w-0 items-center gap-3">
                    <span
                      className={`w-[46px] shrink-0 rounded-full py-0.5 text-center text-[11.5px] font-bold ${
                        r.side === "buy" ? "bg-up/12 text-up" : "bg-down/12 text-down"
                      }`}
                    >
                      {r.side === "buy" ? "Buy" : "Sell"}
                    </span>
                    <Coin mint={r.mint} symbol={r.symbol} meta={meta} small />
                  </span>
                  <span className={`${NUM} text-right text-[14px] text-champagne`}>{r.usd ? money(r.usd) : "—"}</span>
                  <span className={`${NUM} hidden text-right text-[13.5px] sm:block ${r.pnlPct === null ? "text-mute" : r.pnlPct >= 0 ? "text-up" : "text-down"}`}>
                    {r.pnlPct === null ? "—" : `${r.pnlPct >= 0 ? "+" : "−"}${Math.abs(r.pnlPct).toFixed(1)}%`}
                  </span>
                  <span className="text-right text-[12.5px] text-ash">{agoLabel(r.agoMin)}</span>
                </Row>
              ))}
            </ul>
          </>
        ))}
    </div>
  );
}

const GRID = "grid grid-cols-[1fr_auto_auto] items-center gap-4 sm:grid-cols-[minmax(0,1.6fr)_1fr_1fr_1fr_16px]";

function Head({ cols }: { cols: string[] }) {
  return (
    <div className={`${GRID} hidden border-b border-hairline px-5 py-2.5 text-[12px] font-medium text-ash sm:grid`}>
      <span>{cols[0]}</span>
      <span className="text-right">{cols[1]}</span>
      <span className="text-right">{cols[2]}</span>
      <span className="text-right">{cols[3]}</span>
      <span />
    </div>
  );
}

function Row({ mint, children }: { mint: string; children: React.ReactNode }) {
  return (
    <li>
      <Link href={`/trade?mint=${mint}`} className={`${GRID} group border-b border-hairline px-4 py-3 transition-colors last:border-0 hover:bg-slate/40 sm:px-5`}>
        {children}
        <ChevronIcon className="hidden size-4 text-mute transition-colors group-hover:text-champagne sm:block" />
      </Link>
    </li>
  );
}

function Coin({ mint, symbol, meta, sub, small }: { mint: string; symbol: string; meta: Meta; sub?: string; small?: boolean }) {
  const listed = marketByMint(mint);
  return (
    <span className="flex min-w-0 items-center gap-3">
      <CoinMark symbol={symbol} icon={meta[mint]?.icon} hue={listed?.hue} glyph={listed?.glyph} size={small ? 28 : 36} />
      <span className="min-w-0">
        <span className="block truncate text-[14.5px] font-bold text-champagne">{symbol}</span>
        {sub && <span className="block truncate text-[12px] text-ash">{sub}</span>}
      </span>
    </span>
  );
}

function Pnl({ usd, pct }: { usd: number | null; pct: number | null }) {
  if (usd === null) return <span className="text-right text-[14px] text-mute">—</span>;
  return (
    <span className="text-right">
      <span className={`${NUM} block text-[14px] ${tone(usd)}`}>{signed(usd)}</span>
      {pct !== null && <span className={`${NUM} block text-[11.5px] ${tone(usd)} opacity-80`}>{`${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(1)}%`}</span>}
    </span>
  );
}

function Fig({ label, value, cls = "text-champagne" }: { label: string; value: string; cls?: string }) {
  return (
    <div>
      <p className="text-[12px] text-ash">{label}</p>
      <p className={`${NUM} mt-0.5 text-[18px] ${cls}`}>{value}</p>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="px-5 py-14 text-center text-[13.5px] text-ash">{text}</p>;
}

/** Above the pods: how many closed, how many won, and the net of them all. */
function ClosedSummary({ t }: { t: Trader }) {
  const won = t.closed.filter((c) => c.returnedUsd > c.investedUsd).length;
  const net = t.closed.reduce((s, c) => s + c.returnedUsd - c.investedUsd, 0);
  return (
    <div className="flex gap-8 border-b border-hairline px-4 py-3.5 sm:px-5">
      <Fig label="Closed" value={String(t.closed.length)} />
      <Fig label="In profit" value={`${won} of ${t.closed.length}`} />
      <Fig label="Net" value={signed(net)} cls={tone(net)} />
    </div>
  );
}
