"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Bead } from "@/lib/beads/rows";
import { CHECKS, METRICS, type Check, type Lane } from "@/lib/launches/view";
import { compact, compactUsd, money } from "@/lib/format";
import { age } from "@/components/beads/row";
import { CoinFace } from "./coin-face";
import type { LaunchSettings } from "./settings";
import type { Holding } from "./coin-row";

/**
 * One coin, dense (31 Dec 2026, drawn from the user's reference). The roomy
 * card (coin-row.tsx) is kept; this is the row the lanes use now.
 *
 *   picture   a square picture, its curve shown as the frame, the short
 *             address under it
 *   line 1    ticker and name · copy · volume and market cap
 *   line 2    age · X, website, Telegram, search · holders ·
 *             fees, net buying, trades and the buy/sell bar
 *   line 3    the X handle · one-tap buy
 *   line 4    top 10 · dev · snipers · insiders · bundles as symbols, each
 *             red over the trader's own limit and green under it
 *
 * Clicking anywhere on the row opens the coin's trading page (31 Dec 2026,
 * the user). Its own buttons and links keep their jobs; the ⋯ button opens
 * Sell all / Watch / Hide under the row.
 */
export function PulseRow({
  b,
  lane,
  now,
  s,
  open,
  holding,
  busy,
  watched,
  onToggle,
  onBuy,
  onSell,
  onWatch,
  onHide,
  onCopy,
}: {
  b: Bead;
  lane: Lane;
  now: number | null;
  s: LaunchSettings;
  open: boolean;
  holding: Holding | null;
  busy: boolean;
  watched: boolean;
  onToggle: () => void;
  onBuy: () => void;
  onSell: () => void;
  onWatch: () => void;
  onHide: () => void;
  onCopy: () => void;
}) {
  const p = lane === 2 ? 1 : (b.progress ?? 0);
  const tx = b.buys !== null && b.sells !== null ? b.buys + b.sells : null;
  const share = tx ? (b.buys ?? 0) / tx : null;
  const since = lane === 2 ? (b.graduatedAt ?? b.createdAt) : b.createdAt;
  const short = `${b.mint.slice(0, 4)}…${b.mint.slice(-4)}`;
  const router = useRouter();
  const trade = `/trade?mint=${b.mint}`;
  /* A click on the row trades; a click on anything interactive inside it
     does that thing instead. */
  const go = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("a,button,input,select")) return;
    if (e.metaKey || e.ctrlKey) window.open(trade, "_blank");
    else router.push(trade);
  };

  return (
    <article onClick={go} onMouseEnter={() => router.prefetch(trade)} className={`cursor-pointer border-b border-hairline px-3 py-2.5 ${open ? "bg-slate/40" : "hover:bg-slate/25"}`}>
      <div className="flex gap-3">
        {/* picture: the frame fills round with the curve */}
        <Link href={trade} className="shrink-0 text-center" title={lane === 2 ? "Migrated" : `${Math.floor(p * 100)}% of the curve filled`}>
          <span className="block size-[74px] rounded-[10px] p-[2px]" style={{ background: `conic-gradient(var(--color-up) ${p * 360}deg, var(--color-line) 0deg)` }}>
            <span className="block size-full overflow-hidden rounded-[8px] border-2 border-panel">
              <CoinFace b={b} className="!rounded-none" />
            </span>
          </span>
          <span className="mt-1 block font-mono text-[11px] text-mute">{short}</span>
        </Link>

        <div className="min-w-0 flex-1">
          {/* line 1 */}
          <div className="flex items-baseline gap-2">
            <Link href={trade} className="flex min-w-0 items-baseline gap-1.5 text-left">
              <b className="truncate font-sans text-[15px] font-bold text-champagne">{b.symbol || "?"}</b>
              <span className="truncate font-sans text-[13.5px] text-ash">{b.name}</span>
            </Link>
            <button onClick={onCopy} className="shrink-0 text-mute hover:text-champagne" aria-label="Copy address" title="Copy address">
              <Ico d="M5 5V3.5A1.5 1.5 0 0 1 6.5 2h6A1.5 1.5 0 0 1 14 3.5v6a1.5 1.5 0 0 1-1.5 1.5H11M3.5 5h6A1.5 1.5 0 0 1 11 6.5v6A1.5 1.5 0 0 1 9.5 14h-6A1.5 1.5 0 0 1 2 12.5v-6A1.5 1.5 0 0 1 3.5 5Z" />
            </button>
            <span className="ml-auto shrink-0 whitespace-nowrap font-sans text-[13px] tabular-nums text-ash">
              V <b className="text-[14.5px] font-semibold text-champagne">{compactUsd(b.volumeUsd)}</b>
              <span className="pl-2.5">MC </span>
              <b className="text-[15.5px] font-bold text-champagne">{compactUsd(b.capUsd)}</b>
            </span>
          </div>

          {/* line 2 */}
          <div className="mt-1 flex items-center gap-2.5 font-sans text-[13px] text-ash">
            <b className="font-semibold text-up">{age(since, now)}</b>
            <span className="flex items-center gap-2">
              {b.twitter && (
                <a href={b.twitter} target="_blank" rel="noopener noreferrer" className="hover:text-champagne" aria-label="X account">
                  <Ico d="M3 3l10 10M13 3 3 13" />
                </a>
              )}
              {b.website && (
                <a href={b.website} target="_blank" rel="noopener noreferrer" className="hover:text-champagne" aria-label="Website">
                  <Ico d="M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2Zm-6 6h12M8 2c2 2 2 10 0 12M8 2c-2 2-2 10 0 12" />
                </a>
              )}
              {b.telegram && (
                <a href={b.telegram} target="_blank" rel="noopener noreferrer" className="hover:text-champagne" aria-label="Telegram">
                  <Ico d="M14 3 2 7.5l4.5 1.5L12 5l-4 5 4.5 3.5Z" />
                </a>
              )}
              <a href={`https://x.com/search?q=${encodeURIComponent(b.mint)}`} target="_blank" rel="noopener noreferrer" className="hover:text-champagne" aria-label="Search X for this coin">
                <Ico d="M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Zm3.3 7.8L14 14" />
              </a>
            </span>
            <span className="flex items-center gap-1 tabular-nums" title="Holders">
              <Ico d="M8 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Zm-5 6c0-2.5 2.2-4 5-4s5 1.5 5 4" />
              <b className="font-medium text-champagne">{b.holders && b.holders > 0 ? compact(b.holders) : "—"}</b>
            </span>
            <span className="ml-auto flex shrink-0 items-center gap-2.5 whitespace-nowrap tabular-nums">
              <span title="Fees paid, SOL">
                F <b className="font-medium text-champagne">{b.feesSol === null ? "—" : b.feesSol.toFixed(2)}</b>
              </span>
              {b.netBuyUsd !== null && (
                <span title="Net buying">
                  NB{" "}
                  <b className={`font-medium ${b.netBuyUsd < 0 ? "text-down" : "text-up"}`}>
                    {b.netBuyUsd < 0 ? "−" : "+"}
                    {compactUsd(Math.abs(b.netBuyUsd))}
                  </b>
                </span>
              )}
              <span title="Trades">
                TX <b className="font-medium text-champagne">{tx === null ? "—" : compact(tx)}</b>
              </span>
              {share !== null && (
                <span className="flex h-[3px] w-9 gap-px" title={`${b.buys} buys, ${b.sells} sells`}>
                  <i className="rounded-sm bg-up" style={{ width: `${share * 100}%` }} />
                  <i className="flex-1 rounded-sm bg-down" />
                </span>
              )}
            </span>
          </div>

          {/* line 3 */}
          <div className="mt-1 flex h-[26px] items-center gap-2">
            <span className="min-w-0 truncate font-sans text-[12.5px] text-action">
              {b.handle ?? ""}
              {holding && <span className="pl-2 font-semibold text-accent">You hold {money(holding.valueUsd)}</span>}
            </span>
            <button onClick={onToggle} aria-expanded={open} aria-label="More: sell all, watch, hide" title="Sell all, watch, hide" className="ml-auto grid h-[26px] w-7 shrink-0 place-items-center rounded-full text-ash hover:bg-slate hover:text-champagne">
              <svg width="14" height="4" viewBox="0 0 14 4" fill="currentColor" aria-hidden>
                <circle cx="2" cy="2" r="1.5" />
                <circle cx="7" cy="2" r="1.5" />
                <circle cx="12" cy="2" r="1.5" />
              </svg>
            </button>
            <button
              onClick={onBuy}
              disabled={busy || b.priceUsd === null}
              className="flex h-[26px] shrink-0 items-center gap-1 rounded-full bg-[#f8f9fc] px-2.5 font-sans text-[12.5px] font-semibold text-[#121317] hover:bg-white disabled:bg-slate disabled:text-mute"
              title={b.priceUsd === null ? "No price yet, so nothing can be bought" : `Buys $${s.size} of ${b.symbol} on your paper balance`}
            >
              <svg width="10" height="12" viewBox="0 0 10 12" fill="currentColor" aria-hidden>
                <path d="M6 0 0 7h4l-1 5 6-7H5Z" />
              </svg>
              {busy ? "…" : `$${s.size}`}
            </button>
          </div>

          {/* line 4 */}
          <div className="mt-1 flex flex-wrap items-center gap-1">
            {s.show.chk &&
              CHECKS.map((c) => <Pill key={c} c={c} b={b} limit={s.lim[c]} />)}
          </div>
        </div>
      </div>

      {open && (
        <div className="mt-2.5 flex flex-wrap gap-2 border-t border-hairline pt-2.5 pl-[86px]">
          {holding && (
            <button onClick={onSell} className={ACT}>
              Sell all
            </button>
          )}
          <button onClick={onWatch} className={ACT}>
            {watched ? "Stop watching" : "Watch"}
          </button>
          <button onClick={onHide} className={ACT}>
            Hide
          </button>
          <span className="self-center font-sans text-[12.5px] text-ash">
            Liquidity {lane < 2 && (b.liquidityUsd ?? 0) <= 0 ? "on its curve" : compactUsd(b.liquidityUsd)} · {b.launchpad ?? "—"}
          </span>
        </div>
      )}
    </article>
  );
}

const ACT = "inline-flex min-h-8 items-center rounded-lg border border-line px-2.5 font-sans text-[13px] font-medium text-champagne hover:border-ash";

/* Symbols only, the way trenches screens show them (31 Dec 2026, the user):
   a small drawing and the figure. The full name is in each box's tooltip.
     top 10    a person with a star       dev       a chef's hat
     snipers   cross-hairs                insiders  a ghost
     bundles   three stacked boxes */
const GLYPH: Record<Check, string> = {
  top: "M7 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM2 14c0-2.6 2.2-4.2 5-4.2 1 0 1.9.2 2.6.5M12.5 9.5l.7 1.4 1.5.2-1.1 1 .3 1.5-1.4-.7-1.4.7.3-1.5-1.1-1 1.5-.2Z",
  dev: "M4.5 9.5h7v4h-7ZM4.5 9.5C2.8 9.3 2 8 2 6.8 2 5.3 3.2 4.2 4.6 4.3 5 2.9 6.4 2 8 2s3 .9 3.4 2.3c1.4-.1 2.6 1 2.6 2.5 0 1.2-.8 2.5-2.5 2.7",
  snip: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM8 1v3M8 12v3M1 8h3M12 8h3M8 7.2v1.6",
  ins: "M3.5 14V7a4.5 4.5 0 0 1 9 0v7l-1.5-1.2L9.5 14 8 12.8 6.5 14 5 12.8ZM6.3 7.3h.01M9.7 7.3h.01",
  bun: "M5.5 2.5h5v4h-5ZM2 9.5h5v4H2ZM9 9.5h5v4H9Z",
};

function Pill({ c, b, limit }: { c: Check; b: Bead; limit: number }) {
  const v = c === "top" ? b.topHoldersPct : c === "dev" ? b.devPct : c === "snip" ? b.sniperPct : c === "ins" ? b.insiderPct : b.bundles;
  const over = v !== null && v > limit;
  const shown = v === null ? "—" : c === "bun" ? String(Math.round(v)) : `${Math.round(v)}%`;
  return (
    <span
      title={`${METRICS[c].label}${over ? `: above your ${limit}${c === "bun" ? "" : "%"} limit` : ""}`}
      className={`flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 font-sans text-[11.5px] tabular-nums ${
        v === null ? "border-hairline text-mute" : over ? "border-down/40 text-down" : "border-up/30 text-up"
      }`}
    >
      <Ico d={GLYPH[c]} />
      {shown}
    </span>
  );
}

function Ico({ d }: { d: string }) {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}
