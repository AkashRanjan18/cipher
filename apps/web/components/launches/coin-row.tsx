"use client";

import Link from "next/link";
import type { Bead } from "@/lib/beads/rows";
import { CHECKS, METRICS, type Check, type Lane } from "@/lib/launches/view";
import { compact, compactUsd, money } from "@/lib/format";
import { age } from "@/components/beads/row";
import { CoinFace } from "./coin-face";
import type { LaunchSettings } from "./settings";

/**
 * One coin in a lane.
 *
 *   line 1   icon in a ring that fills with the curve · ticker, name, age ·
 *            market cap and where it is
 *            (the creator's record was removed on the user's instruction,
 *            29 Dec 2026)
 *   line 2   volume · net buying · trades · holders · what you hold
 *   bar      buys against sells
 *   line 3   the five "who holds it" figures, each underlined when it is
 *            over the trader's own limit · the one-tap Buy
 *   open     the details, and Trade / Sell all / Watch / Copy / X / Hide
 *
 * The row is built the same on every refresh and only its values change, so
 * a tap never lands on a button that moved.
 */

export interface Holding {
  valueUsd: number;
  pnlUsd: number;
}

export function CoinRow({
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
  const status = lane === 2 ? "Open market" : b.progress === null ? "On its curve" : `${Math.floor(b.progress * 100)}% filled`;
  const since = lane === 2 ? (b.graduatedAt ?? b.createdAt) : b.createdAt;

  return (
    <article className={`border-b border-hairline px-3.5 pb-3.5 pt-3 transition-colors sm:px-4 ${open ? "bg-slate/40" : "hover:bg-slate/30"}`}>
      <button onClick={onToggle} aria-expanded={open} className="grid w-full grid-cols-[46px_minmax(0,1fr)_auto] items-center gap-3 text-left">
        <span
          className="block size-[46px] rounded-full p-[2px]"
          style={{ background: `conic-gradient(var(--color-champagne) ${p * 360}deg, var(--color-line) 0deg)` }}
          title={lane === 2 ? "Graduated" : b.progress === null ? undefined : `${(b.progress * 100).toFixed(1)}% of the curve filled`}
        >
          <span className="block size-full rounded-full border-[3px] border-panel">
            <CoinFace b={b} />
          </span>
        </span>
        <span className="min-w-0">
          <span className="flex items-baseline gap-1.5 whitespace-nowrap">
            <b className="font-sans text-[16px] font-bold tracking-tight text-champagne">{b.symbol || "?"}</b>
            <span className="truncate font-sans text-[13.5px] text-ash">{b.name}</span>
          </span>
          <span className="block truncate font-sans text-[13px] text-ash">
            <b className="font-medium text-champagne">{age(since, now)}</b> old
          </span>
        </span>
        <span className="text-right">
          <b className="block font-sans text-[18px] font-bold leading-tight tabular-nums text-champagne">{compactUsd(b.capUsd)}</b>
          <span className="block font-sans text-[12.5px] text-ash">{status}</span>
        </span>
      </button>

      {s.show.flow && (
        <>
          <div className="mt-2.5 flex flex-wrap gap-x-3.5 gap-y-0.5 font-sans text-[13px] text-ash tabular-nums">
            <span>
              Vol <b className="font-medium text-champagne">{compactUsd(b.volumeUsd)}</b>
            </span>
            {b.netBuyUsd !== null && (
              <span>
                Net{" "}
                <b className={`font-medium ${b.netBuyUsd < 0 ? "text-down" : "text-up"}`}>
                  {b.netBuyUsd < 0 ? "−" : "+"}
                  {compactUsd(Math.abs(b.netBuyUsd))}
                </b>
              </span>
            )}
            <span>
              <b className="font-medium text-champagne">{tx === null ? "—" : compact(tx)}</b> trades
            </span>
            <span>
              <b className="font-medium text-champagne">{b.holders && b.holders > 0 ? compact(b.holders) : "—"}</b> holders
            </span>
            {holding && <span className="font-semibold text-accent">You hold {money(holding.valueUsd)}</span>}
          </div>
          {share !== null && (
            <div className="mt-2 flex h-[3px] gap-0.5" title={`${b.buys} buys, ${b.sells} sells`}>
              <i className="rounded-sm bg-up transition-[width] duration-500" style={{ width: `${share * 100}%` }} />
              <i className="flex-1 rounded-sm bg-down" />
            </div>
          )}
        </>
      )}

      <div className={`mt-2.5 flex items-end gap-3.5 ${s.show.chk ? "" : "justify-end"}`}>
        {s.show.chk && (
          <div className="grid flex-1 grid-cols-5 gap-1.5">
            {CHECKS.map((c) => (
              <Figure key={c} c={c} b={b} limit={s.lim[c]} />
            ))}
          </div>
        )}
        <button
          onClick={onBuy}
          disabled={busy || b.priceUsd === null}
          className="min-h-[42px] shrink-0 whitespace-nowrap rounded-xl border border-line px-3.5 font-sans text-[14px] font-semibold text-champagne transition-colors hover:border-champagne hover:bg-champagne hover:text-ink disabled:border-hairline disabled:bg-transparent disabled:text-mute"
          title={b.priceUsd === null ? "No price yet, so nothing can be bought" : `Buys $${s.size} of ${b.symbol} on your paper balance`}
        >
          {busy ? "Buying…" : `Buy $${s.size}`}
        </button>
      </div>

      {open && (
        <div className="mt-3.5 border-t border-hairline pt-3.5">
          <dl className="grid grid-cols-2 gap-x-5 gap-y-2 font-sans text-[13.5px]">
            {[
              ...(holding
                ? ([
                    ["You hold", <span key="h" className="font-semibold text-accent">{money(holding.valueUsd)}</span>],
                    [
                      "Your profit",
                      <span key="p" className={holding.pnlUsd < 0 ? "text-down" : "text-up"}>
                        {holding.pnlUsd < 0 ? "−" : "+"}
                        {money(Math.abs(holding.pnlUsd))}
                      </span>,
                    ],
                  ] as const)
                : []),
              ["Creator holds", b.devPct === null ? "—" : `${b.devPct.toFixed(1)}%`],
              ["Fees paid", b.feesSol === null ? "—" : `${b.feesSol.toFixed(2)} SOL`],
              ["Liquidity", lane < 2 && (b.liquidityUsd ?? 0) <= 0 ? "On its curve" : compactUsd(b.liquidityUsd)],
              ["Launchpad", b.launchpad ?? "—"],
              ["X account", b.twitter ? "Yes" : "None"],
              ["Website", b.website ? "Yes" : "None"],
            ].map(([k, v]) => (
              <div key={k as string} className="flex justify-between gap-2">
                <dt className="text-ash">{k}</dt>
                <dd className="text-right font-medium text-champagne">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-3.5 flex flex-wrap gap-2">
            <Link href={`/trade?mint=${b.mint}`} className={ACT}>
              Trade
            </Link>
            {holding && (
              <button onClick={onSell} className={ACT}>
                Sell all
              </button>
            )}
            <button onClick={onWatch} className={ACT}>
              {watched ? "Stop watching" : "Watch"}
            </button>
            <button onClick={onCopy} className={ACT}>
              Copy address
            </button>
            {b.twitter ? (
              <a href={b.twitter} target="_blank" rel="noopener noreferrer" className={ACT}>
                Open X
              </a>
            ) : (
              <a href={`https://x.com/search?q=${encodeURIComponent(b.mint)}`} target="_blank" rel="noopener noreferrer" className={ACT}>
                Search X
              </a>
            )}
            <button onClick={onHide} className={ACT}>
              Hide
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

const ACT =
  "inline-flex min-h-10 items-center rounded-[10px] border border-line px-3 font-sans text-[13.5px] font-medium text-champagne hover:border-ash";

function Figure({ c, b, limit }: { c: Check; b: Bead; limit: number }) {
  const v = c === "top" ? b.topHoldersPct : c === "dev" ? b.devPct : c === "snip" ? b.sniperPct : c === "ins" ? b.insiderPct : b.bundles;
  const over = v !== null && v > limit;
  const shown = v === null ? "—" : c === "bun" ? String(Math.round(v)) : `${v.toFixed(1)}%`;
  return (
    <div title={over ? `Above your ${limit}${c === "bun" ? "" : "%"} limit` : undefined}>
      <span className={`block font-sans text-[12px] ${over ? "text-champagne" : "text-ash"}`}>{METRICS[c].label}</span>
      <b
        className={`block font-sans text-[13.5px] tabular-nums ${
          over ? "font-bold text-champagne underline decoration-2 underline-offset-4" : "font-normal text-ash"
        }`}
      >
        {shown}
      </b>
    </div>
  );
}
