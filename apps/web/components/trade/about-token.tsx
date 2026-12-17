"use client";

import { useState } from "react";
import { WINDOWS, type TokenInfo, type WindowKey } from "@/lib/chain/tokens";
import { compactUsd, pct } from "@/lib/format";

/**
 * What this token IS, and who has been trading it.
 *
 * Built to fomo's panel, which sits under the ticket and answers the question
 * a trader asks between deciding to look and deciding to buy: is anything
 * happening here, and is it one-sided.
 *
 * TWO THINGS IN THE REFERENCE ARE NOT BUILT, and both were left out rather
 * than approximated.
 *
 *   THE 4H CHIP. fomo shows 5M · 1H · 4H · 1D. Jupiter reports 5m, 1h, 6h and
 *   24h, and there is no four-hour window anywhere in the payload. The chip
 *   reads 6H here. A label is a claim about the period a number covers, and
 *   the number is worthless the moment the label is wrong.
 *
 *   BUYERS AND SELLERS. fomo's third bar reads "655 buyers / 826 sellers".
 *   Jupiter reports `numBuys` and `numSells` — TRADES, not people — and one
 *   combined `numTraders`. There is no split of wallets by side to be had, so
 *   this shows the trade counts under their own honest label and puts the
 *   trader count in the facts below. Rendering a split we cannot measure would
 *   be inventing a claim about how many people are on each side of a market,
 *   which is the exact thing the design rule in CLAUDE.md forbids.
 */

/** What each window is called on the chip. */
const LABEL: Record<WindowKey, string> = {
  "5m": "5M",
  "1h": "1H",
  "4h": "4H",
  "24h": "1D",
};

/** Whole numbers with separators. Counts are counts, never abbreviated to "1K". */
const count = new Intl.NumberFormat("en-US");

/**
 * One two-sided bar: a green share and an orange share of the same row.
 *
 * The bar is the point rather than decoration. Two numbers side by side make
 * you do the division; a bar that is two-thirds orange says "more selling than
 * buying" before you have read either figure.
 */
function Split({
  label,
  leftLead,
  leftUnit,
  rightLead,
  rightUnit,
  leftValue,
  rightValue,
  muted = false,
}: {
  label: string;
  /** The number, set bold. "175" */
  leftLead: string;
  /** What it counts, set muted. "buys" */
  leftUnit: string;
  rightLead: string;
  rightUnit: string;
  leftValue: number;
  rightValue: number;
  /** No source behind this row yet: even bars, dimmed, nothing claimed. */
  muted?: boolean;
}) {
  /* `|| 1` below, not a share: with both sides at zero the two bars take
     half each, because 0 against 0 genuinely is even and a zero-width bar
     reads as a rendering failure rather than as an absence of trading. */

  return (
    <div className="flex flex-col gap-1" aria-label={label}>
      <div className="flex items-baseline justify-between gap-2 text-[13.5px]">
        <span className="truncate text-ash">
          <b className="font-bold tabular-nums text-champagne">{leftLead}</b> {leftUnit}
        </span>
        <span className="truncate text-ash">
          <b className="font-bold tabular-nums text-champagne">{rightLead}</b> {rightUnit}
        </span>
      </div>
      {/*
        * TWO BARS WITH A GAP, not one track split in two.
        *
        * A single track reads as a progress bar — one quantity filling toward
        * a total. These are two independent quantities being compared, and
        * separating them says so. Sized by `flex-grow` from the raw values, so
        * the widths are the ratio itself rather than a percentage computed
        * twice and rounded differently each time.
        */}
      <div className={`flex h-[7px] gap-[5px] ${muted ? "opacity-25" : ""}`}>
        <i className="block rounded-full bg-up" style={{ flexGrow: leftValue || 1 }} />
        <i className="block rounded-full bg-down" style={{ flexGrow: rightValue || 1 }} />
      </div>
    </div>
  );
}

function LinkChip({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      /* noreferrer as well as noopener: the target should not be told which
         terminal the click came from. */
      rel="noopener noreferrer"
      className="flex h-6 items-center gap-1.5 rounded-lg border border-line bg-slate px-2.5 text-[12.5px] font-semibold text-champagne transition-colors hover:border-ash"
    >
      {children}
    </a>
  );
}

/*
 * `name` is the market's own name when cipher has one. Jupiter calls the SOL
 * mint "Wrapped SOL", so this card disagreed with the chart's "Solana" two
 * inches above it.
 */
export function AboutToken({
  token,
  symbol,
  name,
}: {
  token: TokenInfo | null;
  symbol: string;
  name?: string;
}) {
  const [window, setWindow] = useState<WindowKey>("24h");

  /*
   * The card renders before the token resolves, and says so.
   *
   * Hiding it until the fetch lands makes the column jump by a few hundred
   * pixels every time the market changes, which is worse than a card that is
   * briefly quiet.
   */
  if (!token) {
    return (
      <section className="flex shrink-0 flex-col gap-2 rounded-2xl border border-line bg-panel p-3">
        <h2 className="font-sans text-[16px] font-bold text-champagne">About {symbol}</h2>
        <p className="text-[14px] text-mute">Loading…</p>
      </section>
    );
  }

  const w = token.windows[window];

  return (
    <section className="flex shrink-0 flex-col gap-2 rounded-2xl border border-line bg-panel p-2.5">
      <div>
        {/*
          * THE SANS, NOT THE DISPLAY FACE — and the reason is the glyphs.
          *
          * Caacupé One collides a lowercase "b" into a preceding capital "A",
          * so "About SOL" rendered with the two letters overlapping into one
          * shape. It is not the tracking: setting letter-spacing back to
          * normal leaves the collision exactly where it was. The face is a
          * display face, cut for the wordmark and the hero at size, and this
          * is a 16px card heading in mixed case — which is what the sans is
          * for. Every other card title in the terminal already uses it.
          */}
        <h2 className="font-sans text-[16px] font-bold text-champagne">
          About {token.symbol || symbol}
        </h2>
        {/*
          * Jupiter's token payload carries no description field at all, so
          * this is always the empty state today. It says which it is —
          * "no description found" is a fact about the data, and inventing a
          * sentence about somebody's coin would be worse than a blank.
          */}
        <p className="mt-0.5 text-[13px] text-mute">
          {(() => {
            const shown = name || token.name;
            return shown && shown !== token.symbol ? shown : "No description found";
          })()}
        </p>
      </div>

      {/* ---- the window chips ---- */}
      <div className="grid grid-cols-4 gap-1.5">
        {WINDOWS.map((k) => {
          const stat = token.windows[k];
          const change = stat?.priceChangePct ?? null;
          const on = window === k;
          return (
            <button
              key={k}
              onClick={() => setWindow(k)}
              aria-pressed={on}
              className={`flex h-12 flex-col items-center justify-center rounded-lg border transition-colors ${
                on ? "border-transparent bg-raised" : "border-line hover:border-ash"
              }`}
            >
              <span className="text-[12.5px] text-ash">{LABEL[k]}</span>
              <span
                className={`text-[12.5px] font-semibold tabular-nums ${
                  change === null ? "text-mute" : change >= 0 ? "text-up" : "text-down"
                }`}
              >
                {/* "—" rather than 0.00% for a window with no history. A token
                    minted four minutes ago has not been flat for a day.
                    `pct` supplies the arrow; adding one here printed two. */}
                {pct(change)}
              </span>
            </button>
          );
        })}
      </div>

      {/* ---- who is on each side, over the selected window ---- */}
      {w ? (
        <div className="flex flex-col gap-2.5">
          <Split
            label="Trades"
            leftLead={count.format(w.buys)}
            leftUnit="buys"
            rightLead={count.format(w.sells)}
            rightUnit="sells"
            leftValue={w.buys}
            rightValue={w.sells}
          />
          <Split
            label="Volume"
            leftLead={compactUsd(w.buyVolumeUsd)}
            leftUnit="vol."
            rightLead={compactUsd(w.sellVolumeUsd)}
            rightUnit="vol."
            leftValue={w.buyVolumeUsd}
            rightValue={w.sellVolumeUsd}
          />
          {/*
            * WALLETS, not trades. The row is here and the numbers are not:
            * no free feed checked reports a token's traders split by side,
            * and `buys`/`sells` above are transaction counts wearing a
            * different noun. It reads "—" until a source lands.
            */}
          <Split
            label="Traders by side"
            leftLead={w.buyers === null ? "—" : count.format(w.buyers)}
            leftUnit="buyers"
            rightLead={w.sellers === null ? "—" : count.format(w.sellers)}
            rightUnit="sellers"
            leftValue={w.buyers ?? 0}
            rightValue={w.sellers ?? 0}
            muted={w.buyers === null}
          />
        </div>
      ) : (
        <p className="font-sans text-[11.5px] text-mute">
          Nothing recorded over {LABEL[window]} — this token may be younger than the window.
        </p>
      )}

      {/* ---- where to go and look for yourself ---- */}
      <div className="flex flex-wrap gap-2">
        <LinkChip href={`https://solscan.io/token/${token.mint}`}>Solscan</LinkChip>
        <LinkChip href={`https://x.com/search?q=${encodeURIComponent(token.mint)}`}>
          Search on X
        </LinkChip>
      </div>
    </section>
  );
}
