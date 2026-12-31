"use client";

import { useState } from "react";
import type { Bead } from "@/lib/beads/rows";
import { buyShare, mapX, mapY, type Lane } from "@/lib/launches/view";
import { compactUsd } from "@/lib/format";
import { CoinFace } from "./coin-face";

/**
 * "Who is climbing": every coin on the page as a dot.
 *
 *   left to right   how much of its launch curve is filled; graduated coins
 *                   in the shaded band on the right, spread by market cap
 *   top to bottom   more buying than selling is higher
 *
 * The coins come in already filtered, so the map and the lanes always agree.
 * Tapping a dot opens that coin in its lane.
 */

const TIP = "Left to right: how much of the launch curve is filled. Higher: more buying than selling.";

export function ClimbMap({
  coins,
  open,
  held,
  onPick,
  right,
}: {
  coins: { b: Bead; lane: Lane }[];
  open: string | null;
  held: Set<string>;
  onPick: (mint: string, lane: Lane) => void;
  /** The page's switches, on the map's own title line to save a row. */
  right?: React.ReactNode;
}) {
  const [tip, setTip] = useState(TIP);
  return (
    <section className="rounded-2xl border border-line bg-panel px-3 pb-2.5 pt-3 sm:px-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 font-sans text-[13px] text-ash">
        <h2 className="whitespace-nowrap text-[15px] font-semibold text-champagne">Who is climbing</h2>
        <span className="hidden min-w-0 flex-1 truncate xl:block">{tip}</span>
        {right}
      </div>

      <div className="relative mx-3 mt-2 h-[84px] sm:mx-4 sm:h-[100px]" onPointerLeave={() => setTip(TIP)}>
        {/* the middle line: as many buys as sells */}
        <div className="absolute inset-x-[-14px] top-1/2 border-t border-dashed border-line" />
        {/* the graduated band */}
        <div className="absolute inset-y-0 left-[80%] right-[-14px] rounded-r-xl border-l border-line bg-slate/60" />
        <span className="pointer-events-none absolute left-[-14px] top-0 z-[4] bg-panel pr-2 font-sans text-[12px] text-ash">More buying</span>
        <span className="pointer-events-none absolute bottom-0 left-[-14px] z-[4] bg-panel pr-2 font-sans text-[12px] text-ash">More selling</span>

        {coins.map(({ b, lane }) => {
          const share = buyShare(b);
          const label = `${b.symbol || "?"}, ${compactUsd(b.capUsd)}${share === null ? "" : `, ${Math.round(share * 100)}% buys`}`;
          const on = open === b.mint;
          const mine = held.has(b.mint);
          return (
            <button
              key={b.mint}
              aria-label={label}
              onPointerEnter={() => setTip(label)}
              onClick={() => onPick(b.mint, lane)}
              className={`absolute -m-3 size-6 rounded-full transition-[left,top,transform] duration-1000 hover:z-[3] hover:scale-125 sm:-m-[15px] sm:size-[30px] ${
                on ? "z-[3] scale-125 outline outline-2 outline-offset-2 outline-champagne" : mine ? "outline outline-2 outline-offset-2 outline-accent" : ""
              }`}
              style={{ left: `${mapX(b, lane)}%`, top: `${mapY(b)}%` }}
            >
              <CoinFace b={b} />
            </button>
          );
        })}
      </div>

      <div className="relative mx-3 mt-2 h-5 font-sans text-[12px] text-ash sm:mx-4">
        {[
          ["9%", "Launch"],
          ["24%", "20%"],
          ["52%", "60%"],
          ["90%", "Graduated"],
        ].map(([left, t]) => (
          <span key={t} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left }}>
            {t}
          </span>
        ))}
      </div>
    </section>
  );
}
