"use client";

import { useState } from "react";
import { compact, compactUsd } from "@/lib/format";
import type { Bead } from "@/lib/beads/rows";

/**
 * One Beads row, redesigned 18 Dec 2026 on the user's instruction: Axiom's
 * Pulse for the energy, kept sober, and the four numbers that
 * decide a trade (market cap, volume, liquidity, holders) as the loudest
 * thing on the row.
 *
 *   ┌──────┐  SYMBOL name ⧉                           12s  𝕏 🌐
 *   │ icon │  MC $8.6K   V $41   L $9.2K   H 24
 *   │ ring │
 *   └──────┘
 *   Ab12…pump  F 0.24  NB +$25  TX 4 ▬▬▬          @handle
 *             [T10 22%] [Dev <1%] [Snipers 3%] …        [⚡ Trade]
 *
 * A first version gave each of the four its own coloured box. The user
 * turned it down the same evening ("not for a 5-year-old"): the emphasis is
 * size and weight, and colour is kept for what MEANS something: MC by size,
 * green and red for safe and risky, the curve frame.
 */

/* Axiom colours a market cap by size: cool while small, warm from $30K. */
const BIG_CAP = 30_000;

/* Axiom's red lines for the holder make-up: top 10 from 15%, others from 10%. */
const RED = { top10: 15, dev: 10, snipers: 10, insiders: 10, bots: 10 } as const;

export type Col = "fresh" | "stretch" | "migrated";

export function age(from: number | null, now: number | null): string {
  if (from === null || now === null) return "—";
  const s = Math.max(0, Math.floor((now - from) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

export function Row({ b, now, column }: { b: Bead; now: number | null; column: Col }) {
  const since = column === "migrated" ? b.graduatedAt : b.createdAt;
  const young = since !== null && now !== null && now - since < 60_000;
  const tx = b.buys !== null && b.sells !== null ? b.buys + b.sells : null;
  const buyShare = tx ? (b.buys ?? 0) / tx : null;
  /* Graduated and then emptied: the creator pulled the pool. */
  const drained = b.checked && b.liquidityUsd !== null && b.liquidityUsd < 500 && column === "migrated";
  /* Zero holders is not a coin that exists: it is Jupiter not having
     counted yet. */
  const holders = b.holders === null || b.holders <= 0 ? "—" : b.holders < 1000 ? String(Math.round(b.holders)) : compact(b.holders);
  /* A coin still on its curve has no pool, so Jupiter reports no liquidity:
     the curve itself is the counterparty. Saying "on curve" is the truth;
     "$0.00" would say nobody could sell. */
  const onCurve = column !== "migrated" && (b.progress === null || b.progress < 1);
  const liq =
    b.liquidityUsd !== null && b.liquidityUsd > 0 ? compactUsd(b.liquidityUsd) : onCurve && b.checked ? "curve" : "—";

  return (
    <li className={`bead-row border-b border-hairline ${young ? "bead-new" : ""}`}>
      <a href={`/trade?mint=${b.mint}`} className="group flex gap-2.5 px-2.5 py-3 sm:gap-3 sm:px-3 transition-colors hover:bg-slate/70">
        <div className="flex shrink-0 flex-col items-center gap-1.5">
          <Icon b={b} />
          <Mint mint={b.mint} />
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-2">
          {/* who it is, how old, where it talks */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-baseline gap-1.5">
              <span className="shrink-0 text-[16px] font-bold tracking-tight text-champagne">{b.symbol || "?"}</span>
              <span className="truncate text-[13px] text-ash">{b.name}</span>
            </div>
            <div className="flex shrink-0 items-center gap-2 text-[12px]">
              <Socials b={b} />
              <span className={`tabular-nums font-semibold ${young ? "text-up-bright" : "text-up"}`}>{age(since, now)}</span>
            </div>
          </div>

          {/* THE FOUR NUMBERS, the most important thing on the row: made
              loud by size and weight, not by colour. Only MC is coloured, as
              Axiom does, cool under $30K and warm above it. */}
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 tabular-nums">
            <Stat label="MC" value={compactUsd(b.capUsd)} cls={b.capUsd !== null && b.capUsd >= BIG_CAP ? "text-id-coral" : "text-accent"} big />
            <Stat label="V" value={compactUsd(b.volumeUsd)} title={b.window ? `Volume, last ${b.window}` : "Volume"} />
            <Stat
              label="L"
              value={drained ? "drained" : liq}
              cls={drained ? "text-down" : undefined}
              title={liq === "curve" ? "Liquidity: still on its bonding curve, no pool yet" : "Liquidity: money in the pool"}
            />
            <Stat label="H" value={holders} title="Holders" />
          </div>

          {/* flow: fees, net buying, trades */}
          <div className="flex items-center justify-between gap-2 text-[11.5px] text-mute">
            <div className="flex min-w-0 items-center gap-2.5 tabular-nums">
              {b.feesSol !== null && (
                <span title="Fees traders have paid on it, in SOL">
                  F <span className="font-semibold text-champagne">{b.feesSol < 10 ? b.feesSol.toFixed(2) : compact(b.feesSol)}</span>
                </span>
              )}
              {b.netBuyUsd !== null && (
                <span title={b.window ? `Bought minus sold, last ${b.window}` : "Bought minus sold"}>
                  NB{" "}
                  <span className={`font-semibold ${b.netBuyUsd >= 0 ? "text-up" : "text-down"}`}>
                    {b.netBuyUsd >= 0 ? "+" : "−"}
                    {compactUsd(Math.abs(b.netBuyUsd))}
                  </span>
                </span>
              )}
              <span title={b.window ? `Trades, last ${b.window}` : "Trades"} className="flex items-center gap-1.5">
                TX <span className="font-semibold text-champagne">{tx === null ? "—" : compact(tx)}</span>
                {buyShare !== null && (
                  <span className="flex h-1 w-8 overflow-hidden rounded-full bg-down" title={`${b.buys} buys, ${b.sells} sells`}>
                    <span className="h-full bg-up" style={{ width: `${Math.round(buyShare * 100)}%` }} />
                  </span>
                )}
              </span>
            </div>
            {b.handle && <span className="truncate text-[11.5px] font-medium text-action">{b.handle}</span>}
          </div>

          {/* holder make-up, in Axiom's order, and the way in */}
          <div className="flex items-end justify-between gap-2">
            <div className="flex min-w-0 flex-wrap gap-1">
              {!b.checked && <Pill text="unchecked" title="Too new: no safety data yet" />}
              <Pct icon="◎" label="T10" v={b.topHoldersPct} red={RED.top10} title="Held by the 10 largest wallets" />
              <Pct
                icon="♛"
                label="Dev"
                v={b.devPct}
                red={RED.dev}
                title="Held by the creator"
                extra={b.devFundedAt !== null && now !== null ? age(b.devFundedAt, now) : null}
                extraTitle="How long ago the creator's wallet was first funded"
              />
              <Pct icon="⌖" label="Snipers" v={b.sniperPct} red={RED.snipers} title="Held by wallets that bought in the first moments" />
              <Pct icon="◈" label="Insiders" v={b.insiderPct} red={RED.insiders} title="Held by wallets linked to the creator" />
              <Pct icon="⚙" label="Bots" v={b.botPct} red={RED.bots} title="Held by wallets Jupiter flags as bots" />
              {b.bundles !== null && b.bundles > 0 && (
                <Pill text={`${compact(b.bundles)} bundles`} title="Buys made in bundles, a sign of one buyer posing as many" bad={b.bundles >= 10} />
              )}
              {b.devMints !== null && b.devMints > 1 && (
                <Pill
                  text={`dev ${b.devMigrations ?? 0}/${compact(b.devMints)}`}
                  title={`This creator launched ${b.devMints} coins; ${b.devMigrations ?? 0} graduated`}
                  bad={b.devMints >= 20 && (b.devMigrations ?? 0) / b.devMints < 0.05}
                />
              )}
              {b.dexPaid && <Pill text="Paid" title="Someone paid DexScreener for its listing" good />}
            </div>
            {/* Opens the coin in the terminal, where the buy runs through the
                one path that checks it and takes cipher's fee. Not a one-click
                buy: it says Trade because that is what it does. */}
            <span className="shrink-0 rounded-full bg-action px-3 py-1 text-[12px] font-bold text-white transition-colors group-hover:bg-action-bright">
              ⚡ Trade
            </span>
          </div>
        </div>
      </a>
    </li>
  );
}

function Stat({ label, value, cls, big, title }: { label: string; value: string; cls?: string; big?: boolean; title?: string }) {
  return (
    <span title={title} className="flex shrink-0 items-baseline gap-1">
      <span className="text-[11px] font-medium text-mute">{label}</span>
      <span className={`truncate font-bold ${big ? "text-[15px]" : "text-[13.5px]"} ${cls ?? "text-champagne"}`}>{value}</span>
    </span>
  );
}

function Pct(props: { icon: string; label: string; v: number | null; red: number; title: string; extra?: string | null; extraTitle?: string }) {
  if (props.v === null) return null;
  const bad = props.v > props.red;
  return (
    <span
      title={`${props.title}: ${props.v.toFixed(1)}%`}
      className={`flex items-center gap-1 rounded-md border border-line px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums ${
        bad ? "text-down" : "text-up"
      }`}
    >
      <span className="text-mute">{props.icon}</span>
      <span className="font-medium text-ash">{props.label}</span>
      {props.v < 1 && props.v > 0 ? "<1" : props.v.toFixed(0)}%
      {props.extra && (
        <span className="font-medium text-ash" title={props.extraTitle}>
          {props.extra}
        </span>
      )}
    </span>
  );
}

function Pill({ text, title, bad, good }: { text: string; title: string; bad?: boolean; good?: boolean }) {
  return (
    <span
      title={title}
      className={`rounded-md border border-line px-1.5 py-0.5 text-[10.5px] font-semibold ${
        bad ? "text-down" : good ? "text-up" : "text-ash"
      }`}
    >
      {text}
    </span>
  );
}

/* The start and end of the address, as Axiom prints it under the picture.
   Clicking copies the whole of it instead of opening the coin. */
function Mint({ mint }: { mint: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span
      role="button"
      tabIndex={0}
      title={`Copy ${mint}`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void navigator.clipboard?.writeText(mint).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        });
      }}
      className="cursor-pointer text-[10.5px] text-mute hover:text-champagne"
    >
      {copied ? "copied ✓" : `${mint.slice(0, 4)}…${mint.slice(-4)}`}
    </span>
  );
}

/* The picture inside a frame that fills with the curve, as Axiom draws it:
   the frame is the progress bar, and it glows once past 80%. Hovering shows
   the exact figure and a larger picture. A graduated coin's frame is full. */
function Icon({ b }: { b: Bead }) {
  const [broken, setBroken] = useState(false);
  const p = b.progress;
  const pct = p === null ? null : Math.round(p * 10_000) / 100;
  const ring = p === null ? "var(--color-line)" : `conic-gradient(var(--color-up) ${p * 360}deg, var(--color-line) 0deg)`;
  const hot = p !== null && p >= 0.8;
  const shown = !!b.icon && !broken;
  return (
    <div
      className={`group/icon relative h-[60px] w-[60px] shrink-0 sm:h-[76px] sm:w-[76px] rounded-xl p-[2.5px] ${hot ? "shadow-[0_0_14px_-2px_var(--color-up)]" : ""}`}
      style={{ background: ring }}
      title={pct === null ? undefined : `Bonding: ${pct}%`}
    >
      {shown ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={b.icon!} alt="" loading="lazy" onError={() => setBroken(true)} className="h-full w-full rounded-[9px] bg-slate object-cover" />
      ) : (
        /* No icon known yet: the first letter, never an invented picture. */
        <div className="flex h-full w-full items-center justify-center rounded-[9px] bg-slate text-2xl font-bold text-ash">
          {(b.symbol || "?").slice(0, 1).toUpperCase()}
        </div>
      )}
      {b.launchpad && (
        <span
          title={b.launchpad}
          className="absolute -bottom-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-ink bg-raised px-1 text-[9px] font-bold uppercase text-champagne"
        >
          {b.launchpad.slice(0, 1)}
        </span>
      )}
      {shown && (
        <span className="pointer-events-none absolute left-full top-0 z-20 ml-2 hidden h-44 w-44 overflow-hidden rounded-xl border border-line bg-slate shadow-2xl group-hover/icon:block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={b.icon!} alt="" className="h-full w-full object-cover" />
        </span>
      )}
    </div>
  );
}

/* The row is a link to the trade screen, and a link cannot hold another
   link, so these open in a new tab from a click that stops the row's own. */
function Socials({ b }: { b: Bead }) {
  const all = [
    { url: b.twitter, label: "𝕏", title: "X / Twitter" },
    { url: b.website, label: "🌐", title: "Website" },
    { url: b.telegram, label: "✈", title: "Telegram" },
  ].filter((s): s is { url: string; label: string; title: string } => !!s.url);
  if (all.length === 0) return null;
  return (
    <span className="flex shrink-0 gap-1.5">
      {all.map((s) => (
        <span
          key={s.label}
          role="link"
          tabIndex={0}
          title={`${s.title}: ${s.url}`}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            window.open(s.url, "_blank", "noopener,noreferrer");
          }}
          className="grid h-5 w-5 cursor-pointer place-items-center rounded-full bg-line text-[10.5px] text-ash hover:bg-raised hover:text-champagne"
        >
          {s.label}
        </span>
      ))}
    </span>
  );
}
