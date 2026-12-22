"use client";

import { useState } from "react";
import { CoinMark } from "./coin-mark";
import type { MarketDef } from "@/lib/market";
import type { TokenInfo } from "@/lib/chain/tokens";
import { usd, compact, compactUsd, pct } from "@/lib/format";
import { subZeros } from "@/lib/chart/bus";
import "./coin-bar.css";

/**
 * THE COIN'S TOP BAR — name, the number, then what a trader checks before
 * pressing buy. No boxes (the user, 23 Dec 2026: "remove that box, just have
 * the name on the top, then the value, and then the most important things").
 *
 * The readings, in the order a trader asks them:
 *
 *   how big and how fast     market cap, price, 24h price change
 *   is anyone trading it     24h volume, liquidity
 *   who owns it              holders, top 10 holding, dev holds, age
 *
 * The mint/freeze authorities were taken off on the user's instruction
 * (23 Dec 2026).
 *
 * Every reading hides when its source has nothing for it — a Binance major
 * has no holders, a brand-new token may have no audit yet. A dash would be
 * a reading that says nothing; an absent one says nothing more quietly.
 *
 * Colour only where it means something: the change's direction.
 */
export function CoinBar({
  market,
  icon,
  mint,
  price,
  marketCap,
  change,
  volumeUsd,
  depthUsd,
  holders,
  token,
  onExpand,
}: {
  market: MarketDef;
  icon?: string | null;
  mint: string | null;
  price: number | undefined;
  marketCap: number | null;
  change: number | null;
  volumeUsd: number | null;
  depthUsd: number | null;
  holders: number | null;
  /** The mint's Jupiter record. Null on a Binance pair or while loading. */
  token: TokenInfo | null;
  onExpand?: () => void;
}) {
  const audit = token?.audit ?? null;
  const age = ageOf(token?.createdAt ?? null);

  return (
    <div className="coinbar flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-hairline px-3 py-2.5 lg:flex-nowrap">
      {onExpand && (
        <button onClick={onExpand} aria-label="Open panel" title="Show tokens" className="panel-toggle">
          »
        </button>
      )}

      {/* ---- who it is ---- */}
      <div className="flex shrink-0 items-center gap-2.5">
        <CoinMark symbol={market.base} icon={icon} hue={market.hue} glyph={market.glyph} size={44} />
        <div className="min-w-0">
          <h1 className="coinbar__symbol max-w-[10rem] truncate">{market.base}</h1>
          <p className="coinbar__meta mt-1 flex max-w-[13rem] items-center gap-1.5 truncate">
            {/* A token whose name IS its ticker would read "NTDA · NTDA". */}
            {market.name && market.name !== market.base && <span className="truncate">{market.name}</span>}
            {mint && <CopyMint mint={mint} />}
          </p>
        </div>
      </div>

      {/* ---- what a trader checks ----
          Market cap leads, at the SAME size as the rest (the user, 23 Dec
          2026: the big hero figure was "too big"). It is first because
          memecoins are compared by cap, not by price. */}
      <div className="grid w-full grid-cols-4 gap-x-4 gap-y-2 lg:ml-2 lg:flex lg:w-auto lg:min-w-0 lg:flex-wrap lg:items-center lg:gap-x-5">
        {marketCap !== null && <Reading label="Market cap" value={compactUsd(marketCap)} />}
        {price ? <Reading label="Price" value={shortPrice(price)} /> : null}
        {change !== null && (
          <Reading label="24h price change" value={pct(change)} tone={change >= 0 ? "up" : "down"} />
        )}
        {volumeUsd !== null && <Reading label="24h volume" value={compactUsd(volumeUsd)} />}
        {depthUsd !== null && <Reading label="Liquidity" value={compactUsd(depthUsd)} />}
        {holders !== null && holders > 0 && <Reading label="Holders" value={compact(holders)} />}
        {audit?.topHoldersPercentage != null && (
          <Reading label="Top 10 holding" value={`${audit.topHoldersPercentage.toFixed(1)}%`} />
        )}
        {audit?.devBalancePercentage != null && (
          <Reading label="Dev holds" value={`${audit.devBalancePercentage.toFixed(1)}%`} />
        )}
        {age && <Reading label="Age" value={age} />}
      </div>
    </div>
  );
}

/** Label over value, no surface behind it. */
function Reading({
  label,
  value,
  tone = null,
  title,
}: {
  label: string;
  value: string;
  tone?: "up" | "down" | null;
  title?: string;
}) {
  return (
    /* Centred: each number sits exactly under the middle of its label
       (the user, 23 Dec 2026), so a short value under a long label does
       not hang off to one side. */
    <div className="coinbar__reading min-w-0 text-center" title={title}>
      <div className="coinbar__label">{label}</div>
      <div className={`coinbar__value tabular-nums ${tone === "up" ? "text-up" : tone === "down" ? "text-down" : ""}`}>
        {value}
      </div>
    </div>
  );
}

/**
 * The shortened address, which copies the whole one. Two coins called BONK
 * are told apart by this, and pasting it elsewhere is the most common thing
 * a trader does with it.
 */
function CopyMint({ mint }: { mint: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      onClick={() => {
        void navigator.clipboard?.writeText(mint).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        });
      }}
      title="Copy the token's address"
      className="coinbar__mint shrink-0 tabular-nums hover:text-champagne"
    >
      {done ? "Copied" : `${mint.slice(0, 4)}…${mint.slice(-4)}`}
    </button>
  );
}

/** "$0.000001955" as "$0.0₅1955", the way every terminal writes a tiny price. */
function shortPrice(p: number): string {
  const s = usd(p);
  return s.startsWith("$") ? `$${subZeros(s.slice(1))}` : s;
}

/** "45m", "5h", "12d", "3mo", "2y" — how long the token has existed. */
function ageOf(createdAt: string | null): string | null {
  if (!createdAt) return null;
  const ms = Date.now() - Date.parse(createdAt);
  if (!Number.isFinite(ms) || ms < 0) return null;
  const m = Math.floor(ms / 60_000);
  if (m < 60) return `${Math.max(m, 1)}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d`;
  if (d < 365) return `${Math.floor(d / 30)}mo`;
  return `${Math.floor(d / 365)}y`;
}
