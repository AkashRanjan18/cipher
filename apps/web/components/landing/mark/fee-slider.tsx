"use client";

import { useState } from "react";
import { feeFor, notionalForBudget } from "@/lib/account/paper";
import { money } from "@/lib/format";

/**
 * Drag an amount, see the fee. Worked out by the function that charges it, so
 * this cannot quote a price the terminal does not honour.
 *
 * The "SOL, BTC, ETH" / "Any other coin" switch went with the majors' own
 * rate on 29 Dec 2026: one schedule for every coin, so it changed nothing.
 */
const SIZES = [5, 10, 25, 50, 100, 150, 250, 500, 750, 1000, 2500, 5000, 10000];

export function FeeSlider() {
  const [k, setK] = useState(7);
  const usd = SIZES[k];
  const fee = feeFor(notionalForBudget(usd, 0));

  return (
    <div className="mt-8">
      <div className="flex items-end justify-between gap-6">
        <p>
          <span className="block text-[14px] text-(--soft)">You spend</span>
          <span className="text-[clamp(30px,3.2vw,44px)] tabular-nums leading-tight tracking-[-0.04em]">
            ${usd.toLocaleString("en-US")}
          </span>
        </p>
        <p className="text-right">
          <span className="block text-[14px] text-(--soft)">Our fee</span>
          <span className="text-[clamp(30px,3.2vw,44px)] tabular-nums leading-tight tracking-[-0.04em]">{money(fee)}</span>
        </p>
      </div>
      <input
        type="range"
        min={0}
        max={SIZES.length - 1}
        value={k}
        onChange={(e) => setK(Number(e.target.value))}
        aria-label="Trade size"
        aria-valuetext={`$${usd}, fee ${money(fee)}`}
        className="m-range mt-4 w-full"
        style={{ "--at": `${(k / (SIZES.length - 1)) * 100}%` } as React.CSSProperties}
      />
    </div>
  );
}
