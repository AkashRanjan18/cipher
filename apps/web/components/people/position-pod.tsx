"use client";

import Link from "next/link";
import { CoinMark } from "@/components/trade/coin-mark";
import type { TokenMeta } from "@/components/trade/use-token-meta";
import { marketByMint } from "@/lib/chain/markets";
import { money } from "@/lib/format";
import { holdLabel } from "@/lib/people/types";
import { NUM, signed } from "./bits";

/**
 * A CLOSED POSITION, as one card (27 Dec 2026). The user's question that
 * shaped it: bought $1,000 of SOL in six fills, sold it in eight — what is
 * the profit percent? Per fill there is no honest answer. Per POSITION there
 * is exactly one:
 *
 *     profit   = everything sold for − everything paid
 *     percent  = profit ÷ everything paid
 *
 * So the card shows the position, not the fills: two bars, money in and
 * money out, on one scale — the gap between them IS the result, readable
 * before a single number is — and the fill counts underneath, so "6 buys ·
 * 8 sells" says how it was built without pretending each piece has its own
 * percent.
 */
export function PositionPod({
  mint,
  symbol,
  inUsd,
  outUsd,
  buys,
  sells,
  holdMin,
  meta,
}: {
  mint: string;
  symbol: string;
  inUsd: number;
  outUsd: number;
  buys: number;
  sells: number;
  holdMin: number | null;
  meta?: TokenMeta;
}) {
  const pnl = outUsd - inUsd;
  const pct = inUsd > 0 ? (pnl / inUsd) * 100 : 0;
  const up = pnl >= 0;
  const top = Math.max(inUsd, outUsd, 1);
  const listed = marketByMint(mint);
  const color = up ? "var(--color-up)" : "var(--color-down)";

  return (
    <Link
      href={`/trade?mint=${mint}`}
      className="group relative block overflow-hidden rounded-[16px] border border-line bg-ink p-4 transition-colors hover:border-ash/40"
      style={{ backgroundImage: `radial-gradient(120% 90% at 100% 0%, color-mix(in srgb, ${color} 13%, transparent), transparent 60%)` }}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 items-center gap-3">
          <CoinMark symbol={symbol} icon={meta?.icon} hue={listed?.hue} glyph={listed?.glyph} size={38} />
          <span className="min-w-0">
            <span className="block truncate text-[16px] font-bold text-champagne">{symbol}</span>
            <span className="block text-[12px] leading-snug text-ash">
              <span className="whitespace-nowrap">
                {buys} {buys === 1 ? "buy" : "buys"} · {sells} {sells === 1 ? "sell" : "sells"}
              </span>
              {holdMin !== null && <span className="whitespace-nowrap"> · held {holdLabel(holdMin)}</span>}
            </span>
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className={`${NUM} block text-[19px] leading-tight tracking-[-0.01em] ${up ? "text-up" : "text-down"}`}>{signed(pnl)}</span>
          <span className={`${NUM} mt-0.5 inline-block rounded-full px-2 py-[1px] text-[11.5px] ${up ? "bg-up/12 text-up" : "bg-down/12 text-down"}`}>
            {up ? "▲" : "▼"} {Math.abs(pct).toFixed(1)}%
          </span>
        </span>
      </div>

      {/* in and out on one scale: the longer bar is the bigger sum */}
      <div className="mt-4 grid grid-cols-[30px_1fr_auto] items-center gap-x-2.5 gap-y-1.5 text-[11.5px]">
        <span className="text-ash">In</span>
        <span className="h-[6px] overflow-hidden rounded-full bg-slate">
          <span className="block h-full rounded-full bg-ash/60" style={{ width: `${(inUsd / top) * 100}%` }} />
        </span>
        <span className={`${NUM} text-right text-champagne/80`}>{money(inUsd)}</span>
        <span className="text-ash">Out</span>
        <span className="h-[6px] overflow-hidden rounded-full bg-slate">
          <span className="block h-full rounded-full" style={{ width: `${(outUsd / top) * 100}%`, background: color }} />
        </span>
        <span className={`${NUM} text-right text-champagne`}>{money(outUsd)}</span>
      </div>
    </Link>
  );
}
