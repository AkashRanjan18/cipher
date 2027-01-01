"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CoinMark } from "@/components/trade/coin-mark";
import { displayCap } from "@/lib/chain/tokens";
import { age, sortLines, type Frame, type Line, type SortKey } from "@/lib/discover/view";
import type { Spark as SparkData } from "@/lib/discover/sparks";
import { Spark, useSparks } from "./spark";
import { compact, compactUsd, pct, usd } from "@/lib/format";

/**
 * The Discover table.
 *
 * WHAT IT TAKES FROM EACH. fomo: one calm table, one row height, nothing
 * shouting. Axiom: the figures a trader decides on are ON the row (buy/sell
 * pressure, who holds it, whether it can be rugged) instead of a click away.
 * What it leaves: fomo's empty half-screen, and Axiom's nine-number safety
 * grid, which is reduced to the two things that change a decision: how
 * concentrated the holders are, and whether the mint or freeze switch is
 * still on.
 *
 * Every column sorts. The # column returns the list to its own order.
 */

/* One grid for the header and every row, so columns cannot drift. The phone
   gets three columns and a second line under the coin instead. */
const GRID =
  "grid items-center gap-3 px-4 grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[2rem_minmax(13rem,1.7fr)_7.5rem_5.75rem_6.25rem_6.25rem_6.25rem_8.5rem_8.5rem_6rem] xl:grid-cols-[2rem_minmax(13rem,2fr)_7.5rem_7rem_6rem_6.5rem_6.5rem_6.5rem_9rem_5.5rem_10rem_5.5rem] xl:gap-2";

const HEADS: { key: SortKey; label: string; cls?: string }[] = [
  { key: "rank", label: "#" },
  { key: "rank", label: "Coin" },
  { key: "change", label: "Chart", cls: "text-center hidden xl:block" },
  { key: "change", label: "Price", cls: "text-center" },
  { key: "change", label: "Change", cls: "text-center" },
  { key: "cap", label: "MC", cls: "text-center" },
  { key: "liquidity", label: "Liquidity", cls: "text-center" },
  { key: "volume", label: "Volume", cls: "text-center" },
  { key: "trades", label: "Buys / sells", cls: "text-center" },
  { key: "holders", label: "Holders", cls: "text-center hidden xl:block" },
  { key: "rank", label: "Safety", cls: "text-center" },
];

export function Table({ lines, loading, empty, frame }: { lines: Line[]; loading: boolean; empty: string; frame: Frame }) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "rank", desc: true });
  const rows = sortLines(lines, sort.key, sort.desc);
  const now = Date.now();
  const spark = useSparks(rows.map((l) => l.token.mint), frame);

  return (
    <div className="overflow-x-auto rounded-2xl border border-line bg-ink">
      <div className={`${GRID} sticky top-0 z-10 hidden border-b border-hairline bg-panel py-2.5 font-sans text-[12.5px] font-medium uppercase tracking-[0.06em] text-mute md:grid`}>
        {HEADS.map((h, i) => {
          const sortable = h.label !== "Coin" && h.label !== "Safety" && h.label !== "Price" && h.label !== "Chart";
          const on = sortable && sort.key === h.key && (h.key !== "rank" || h.label === "#");
          return (
            <button
              key={i}
              disabled={!sortable}
              onClick={() => setSort((s) => (s.key === h.key ? { key: h.key, desc: !s.desc } : { key: h.key, desc: true }))}
              className={`${h.cls ?? "text-left"} ${on ? "text-champagne" : ""} ${sortable ? "hover:text-champagne" : "cursor-default"}`}
            >
              {h.label === "Chart" ? `${frame} chart` : h.label}
              {on && h.key !== "rank" && <span className="ml-0.5">{sort.desc ? "↓" : "↑"}</span>}
            </button>
          );
        })}
        <span />
      </div>

      {loading ? (
        <Skeleton />
      ) : rows.length === 0 ? (
        <p className="px-4 py-16 text-center font-sans text-[15px] text-ash">{empty}</p>
      ) : (
        rows.map((l) => <Row key={l.token.mint} l={l} now={now} frame={frame} spark={spark(l.token.mint)} />)
      )}
    </div>
  );
}

function Row({ l, now, frame, spark }: { l: Line; now: number; frame: Frame; spark: SparkData | null | undefined }) {
  const router = useRouter();
  const t = l.token;
  const href = `/trade?mint=${t.mint}`;
  const cap = displayCap(t);
  const born = age(t.createdAt, now);
  const traders = t.windows?.[frame]?.traders ?? null;

  return (
    <div
      role="link"
      tabIndex={0}
      onClick={() => router.push(href)}
      onKeyDown={(e) => e.key === "Enter" && router.push(href)}
      className={`${GRID} cursor-pointer border-b border-hairline py-3.5 font-sans text-[15px] tabular-nums transition-colors last:border-b-0 hover:bg-panel`}
    >
      <span className="hidden text-[13.5px] text-mute md:block">{l.rank}</span>

      {/* Coin. On a phone the market figures ride under the name. */}
      <span className="flex min-w-0 items-center gap-3">
        <span className="relative shrink-0">
          <CoinMark symbol={t.symbol} icon={t.icon} size={44} />
          {t.verified && (
            <span title="Verified by Jupiter" className="absolute -bottom-0.5 -right-0.5 grid h-3.5 w-3.5 place-items-center rounded-full bg-action text-[8px] font-bold text-white ring-2 ring-ink">
              ✓
            </span>
          )}
        </span>
        <span className="min-w-0">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-[16.5px] font-semibold text-champagne">{t.symbol || "?"}</span>
            {born && <span className="shrink-0 rounded bg-line px-1 text-[11px] font-medium text-ash">{born}</span>}
          </span>
          <span className="flex items-center gap-1.5 text-[13px] text-ash">
            <span className="truncate">{t.name}</span>
            <Copy mint={t.mint} />
          </span>
          {/* Who is in it: wallets that traded in the window, holders, and
              the launchpad it came from. Only what Jupiter reports. */}
          <span className="mt-0.5 hidden items-center gap-2.5 text-[12px] text-mute md:flex">
            {traders !== null && traders > 0 && (
              <span title={`${traders.toLocaleString()} wallets traded it in the last ${frame}`} className="flex items-center gap-1">
                <Glyph d="M5.5 7a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4ZM1.5 13c0-2.3 1.8-3.8 4-3.8s4 1.5 4 3.8M11 7.2a1.9 1.9 0 1 0 0-3.8M12.2 9.4c1.4.4 2.3 1.6 2.3 3.2" />
                {compact(traders)}
              </span>
            )}
            {t.holderCount > 0 && (
              <span title={`${t.holderCount.toLocaleString()} holders`} className="flex items-center gap-1 xl:hidden">
                <Glyph d="M8 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM3 14c0-2.6 2.2-4.2 5-4.2s5 1.6 5 4.2" />
                {compact(t.holderCount)}
              </span>
            )}
            {t.launchpad && <span className="truncate">{t.launchpad}</span>}
          </span>
          <span className="mt-0.5 block text-[12.5px] text-mute md:hidden">
            {cap ? `${compactUsd(cap)} MC` : "—"} · {l.volume ? `${compactUsd(l.volume)} vol` : "— vol"}
          </span>
        </span>
      </span>

      {/* The window's price line and volume (2 Jan 2027, the user). */}
      <span className="hidden justify-center xl:flex">
        <Spark data={spark} up={l.change} />
      </span>

      {/* Phone: price over change, right-aligned. */}
      <span className="flex flex-col items-end md:hidden">
        <span className="text-champagne">{t.priceUsd ? usd(t.priceUsd) : "—"}</span>
        <Change v={l.change} />
      </span>

      <span className="hidden text-center text-champagne md:block">{t.priceUsd ? usd(t.priceUsd) : "—"}</span>
      <span className="hidden text-center md:block">
        <Change v={l.change} />
      </span>
      <span className="hidden text-center text-champagne md:block">{cap ? compactUsd(cap) : "—"}</span>
      <span className="hidden text-center text-ash md:block">{t.liquidityUsd ? compactUsd(t.liquidityUsd) : "—"}</span>
      <span className="hidden text-center text-ash md:block">{l.volume ? compactUsd(l.volume) : "—"}</span>
      <span className="hidden md:block">
        <Pressure l={l} />
      </span>
      <span className="hidden text-center text-ash xl:block">{t.holderCount ? compact(t.holderCount) : "—"}</span>
      <span className="hidden md:block">
        <Safety l={l} />
      </span>
      <span className="hidden justify-end md:flex">
        <Link
          href={href}
          onClick={(e) => e.stopPropagation()}
          className="rounded-lg border border-action/40 bg-action/10 px-3 py-1.5 text-[13.5px] font-semibold text-action transition-colors hover:bg-action hover:text-white"
        >
          Trade
        </Link>
      </span>
    </div>
  );
}

function Change({ v }: { v: number | null }) {
  if (v === null) return <span className="text-mute">—</span>;
  return <span className={`font-medium ${v >= 0 ? "text-up" : "text-down"}`}>{pct(v)}</span>;
}

/** Buy and sell COUNTS in the window, and the split as a bar. Trades, not wallets. */
function Pressure({ l }: { l: Line }) {
  if (l.buyShare === null) return <span className="text-mute">—</span>;
  return (
    <span className="block">
      <span className="flex justify-between text-[13px]">
        <span className="text-up">{compact(l.buys)}</span>
        <span className="text-down">{compact(l.sells)}</span>
      </span>
      <span className="mt-1 flex h-1 overflow-hidden rounded-full bg-down/70">
        <span className="h-full bg-up" style={{ width: `${l.buyShare * 100}%` }} />
      </span>
    </span>
  );
}

/**
 * Two facts, each a symbol and its figure, the way the trenches screens show
 * them (31 Dec 2026, the user). Person with a star: the share of supply ten
 * wallets hold (red over 30%). Shield: whether more can be minted or any
 * wallet frozen; a tick when neither, a cross when either. An unknown is
 * never shown as safe. The words are in each tooltip.
 */
function Safety({ l }: { l: Line }) {
  const a = l.token.audit;
  const top = a?.topHoldersPercentage ?? null;
  /* Chef's hat: what the coin's creator still holds (red over 10%). */
  const dev = a?.devBalancePercentage ?? null;
  const locked = a?.mintAuthorityDisabled === true && a?.freezeAuthorityDisabled === true;
  const risks = [a?.mintAuthorityDisabled !== true && "more can be minted", a?.freezeAuthorityDisabled !== true && "wallets can be frozen"].filter(Boolean).join(", ");
  return (
    <span className="flex flex-wrap items-center justify-center gap-1 text-[13px] font-medium">
      {top !== null && (
        <span title={`Top 10 wallets hold ${top.toFixed(0)}% of the supply`} className={`flex items-center gap-1 rounded-md border px-1.5 py-0.5 ${top > 30 ? "border-down/40 text-down" : "border-up/30 text-up"}`}>
          <Glyph d="M7 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM2 14c0-2.6 2.2-4.2 5-4.2 1 0 1.9.2 2.6.5M12.5 9.5l.7 1.4 1.5.2-1.1 1 .3 1.5-1.4-.7-1.4.7.3-1.5-1.1-1 1.5-.2Z" />
          {top.toFixed(0)}%
        </span>
      )}
      {dev !== null && (
        <span title={`The creator's wallet holds ${dev.toFixed(1)}% of the supply`} className={`flex items-center gap-1 rounded-md border px-1.5 py-0.5 ${dev > 10 ? "border-down/40 text-down" : "border-up/30 text-up"}`}>
          <Glyph d="M4.5 9.5h7v4h-7ZM4.5 9.5C2.8 9.3 2 8 2 6.8 2 5.3 3.2 4.2 4.6 4.3 5 2.9 6.4 2 8 2s3 .9 3.4 2.3c1.4-.1 2.6 1 2.6 2.5 0 1.2-.8 2.5-2.5 2.7" />
          {dev < 1 && dev > 0 ? "<1" : dev.toFixed(0)}%
        </span>
      )}
      <span
        title={locked ? "Safe: no more can be minted and no wallet can be frozen" : `Risk: ${risks}`}
        className={`flex items-center rounded-md border px-1.5 py-0.5 ${locked ? "border-up/30 text-up" : "border-down/40 text-down"}`}
      >
        <Glyph d={locked ? "M8 1.5 2.5 3.5v4c0 3.3 2.3 5.9 5.5 7 3.2-1.1 5.5-3.7 5.5-7v-4ZM5.5 8l1.8 1.8L10.7 6.4" : "M8 1.5 2.5 3.5v4c0 3.3 2.3 5.9 5.5 7 3.2-1.1 5.5-3.7 5.5-7v-4ZM6 6l4 4M10 6l-4 4"} />
      </span>
    </span>
  );
}

function Glyph({ d }: { d: string }) {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

function Copy({ mint }: { mint: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      title="Copy address"
      onClick={(e) => {
        e.stopPropagation();
        void navigator.clipboard?.writeText(mint).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        });
      }}
      className="shrink-0 text-mute hover:text-champagne"
    >
      {done ? "✓" : `${mint.slice(0, 4)}…`}
    </button>
  );
}

/* The shape of the table before data lands, so the page never reads as empty. */
function Skeleton() {
  return (
    <>
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className={`${GRID} border-b border-hairline py-3 last:border-b-0`}>
          <span className="hidden md:block" />
          <span className="flex items-center gap-3">
            <span className="h-[38px] w-[38px] animate-pulse rounded-full bg-line" />
            <span className="space-y-1.5">
              <span className="block h-3 w-16 animate-pulse rounded bg-line" />
              <span className="block h-2.5 w-24 animate-pulse rounded bg-line/60" />
            </span>
          </span>
          <span className="h-3 w-14 animate-pulse justify-self-end rounded bg-line/60" />
        </div>
      ))}
    </>
  );
}
