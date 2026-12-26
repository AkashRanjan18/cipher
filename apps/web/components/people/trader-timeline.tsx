"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CoinMark } from "@/components/trade/coin-mark";
import type { TokenMeta } from "@/components/trade/use-token-meta";
import { marketByMint } from "@/lib/chain/markets";
import { traderTimeline, type TimelineItem } from "@/lib/people/timeline";
import { agoLabel, type Trader } from "@/lib/people/types";
import { NUM, signed } from "./bits";
import { PositionPod } from "./position-pod";

/**
 * THE TIMELINE inside a profile's Trades tab (27 Dec 2026): fomo's feed,
 * turned into one trader's history and drawn cipher's way — a vertical
 * thread with each coin's mark sitting on it, and the item hanging off it.
 *
 *   ● bought  WIF   $2,150
 *   │
 *   ● closed a position  ┌ pod: in vs out, 6 buys · 8 sells ┐
 *   │
 *   ★ total profit passed +$10,000
 *
 * Filters after fomo's: what to show, and how big.
 */

type Meta = Record<string, TokenMeta>;
type Show = "buy" | "sell" | "closed" | "milestone";
const SHOW: [Show, string][] = [
  ["buy", "Buys"],
  ["sell", "Sells"],
  ["closed", "Closed positions"],
  ["milestone", "Milestones"],
];
const SIZES: [number, string][] = [
  [0, "Any size"],
  [100, "$100+"],
  [1000, "$1K+"],
  [5000, "$5K+"],
];

export function TraderTimeline({ t, meta }: { t: Trader; meta: Meta }) {
  const all = useMemo(() => traderTimeline(t), [t]);
  const [show, setShow] = useState<Record<Show, boolean>>({ buy: true, sell: true, closed: true, milestone: true });
  const [min, setMin] = useState(0);

  const keyOf = (i: TimelineItem): Show => (i.kind === "trade" ? i.trade!.side : i.kind);
  const items = all.filter((i) => show[keyOf(i)] && (i.kind === "milestone" || i.usd >= min));

  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5 border-b border-hairline px-4 py-3 text-[12px] sm:px-5">
        {SHOW.map(([k, label]) => (
          <Chip key={k} on={show[k]} onClick={() => setShow((s) => ({ ...s, [k]: !s[k] }))}>
            {label}
          </Chip>
        ))}
        <span className="mx-1 hidden h-4 w-px bg-line sm:block" />
        {SIZES.map(([v, label]) => (
          <Chip key={v} on={min === v} onClick={() => setMin(v)}>
            {label}
          </Chip>
        ))}
      </div>

      {items.length === 0 ? (
        <p className="px-5 py-14 text-center text-[13.5px] text-ash">{all.length ? "Nothing matches these filters." : "No trades yet."}</p>
      ) : (
        <ol className="px-2 py-2 sm:px-3">
          {items.map((i, n) => (
            <Entry key={i.id} i={i} meta={meta} last={n === items.length - 1} />
          ))}
        </ol>
      )}
    </div>
  );
}

function Entry({ i, meta, last }: { i: TimelineItem; meta: Meta; last: boolean }) {
  const coin = i.trade ?? i.closed;
  const listed = coin ? marketByMint(coin.mint) : null;
  const verb =
    i.kind === "trade" ? (i.trade!.side === "buy" ? "Bought" : "Sold") : i.kind === "closed" ? "Closed a position" : "Milestone";
  const tint = verb === "Bought" ? "text-up" : verb === "Sold" ? "text-down" : i.kind === "milestone" ? "text-accent" : "text-champagne";

  return (
    <li className="relative grid grid-cols-[36px_1fr] gap-3 px-2 pt-4">
      {/* the thread, from under this mark down to the next */}
      {!last && <span aria-hidden className="absolute bottom-0 left-[25.5px] top-[52px] w-[1.5px] rounded-full bg-line" />}
      <span className="relative z-[1] h-fit rounded-full ring-4 ring-panel">
        {coin ? (
          <CoinMark symbol={coin.symbol} icon={meta[coin.mint]?.icon} hue={listed?.hue} glyph={listed?.glyph} size={36} />
        ) : (
          <span className="grid size-9 place-items-center rounded-full bg-accent/15 text-accent">
            <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7" />
            </svg>
          </span>
        )}
      </span>

      <div className="min-w-0 pb-2">
        <p className="flex items-baseline gap-2 pt-1.5 text-[13.5px] leading-tight">
          <span className={`font-semibold ${tint}`}>{verb}</span>
          {i.kind === "trade" && <span className="font-bold text-champagne">{i.trade!.symbol}</span>}
          <span className="ml-auto shrink-0 text-[12px] text-mute">{agoLabel(i.agoMin)}</span>
        </p>

        {i.kind === "trade" && (
          <Link
            href={`/trade?mint=${i.trade!.mint}`}
            className="mt-2 flex items-baseline gap-3 rounded-[12px] bg-ink/60 px-3.5 py-2.5 transition-colors hover:bg-slate/60"
          >
            <span className={`${NUM} text-[17px] text-champagne`}>${Math.round(i.trade!.usd).toLocaleString("en-US")}</span>
            {i.trade!.pnlPct !== null && (
              <span
                className={`${NUM} ml-auto text-[12.5px] ${i.trade!.pnlPct >= 0 ? "text-up" : "text-down"}`}
                title="Against the average price paid for the coins sold"
              >
                {i.trade!.pnlPct >= 0 ? "+" : "−"}
                {Math.abs(i.trade!.pnlPct).toFixed(1)}% vs avg. cost
              </span>
            )}
          </Link>
        )}

        {i.kind === "closed" && (
          <div className="mt-2">
            <PositionPod {...i.closed!} meta={meta[i.closed!.mint]} />
          </div>
        )}

        {i.kind === "milestone" && (
          <div className="mt-2 flex items-baseline gap-2 rounded-[12px] border border-accent/25 bg-accent/[0.06] px-3.5 py-2.5">
            <span className="text-[12.5px] text-ash">Total profit passed</span>
            <span className={`${NUM} text-[17px] text-champagne`}>{signed(i.milestone!.usd)}</span>
          </div>
        )}
      </div>
    </li>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      className={`rounded-full border px-2.5 py-1 font-semibold transition-colors ${
        on ? "border-champagne/70 bg-champagne/10 text-champagne" : "border-line text-ash hover:text-champagne"
      }`}
    >
      {children}
    </button>
  );
}
