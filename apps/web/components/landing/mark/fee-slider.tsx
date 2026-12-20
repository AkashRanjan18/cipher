"use client";

import { useState } from "react";
import { feeFor, MAJOR_MINTS, notionalForBudget } from "@/lib/account/paper";
import { money } from "@/lib/format";

/**
 * Drag an amount, see the fee. Worked out by the function that charges it, so
 * this cannot quote a price the terminal does not honour.
 */
const SIZES = [5, 10, 25, 50, 100, 190, 250, 500, 750, 1000, 2500, 5000, 10000];
const [SOL] = MAJOR_MINTS;

export function FeeSlider() {
  const [k, setK] = useState(7);
  const [major, setMajor] = useState(false);
  const usd = SIZES[k];
  const mint = major ? SOL : undefined;
  const put = notionalForBudget(usd, 0, mint);
  const fee = feeFor(put, mint);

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
      <div className="mt-3 flex gap-1" role="group" aria-label="Kind of coin">
        {[false, true].map((m) => (
          <button
            key={String(m)}
            aria-pressed={major === m}
            onClick={() => setMajor(m)}
            className={`h-10 rounded-lg px-3.5 text-[14px] font-medium transition-colors ${major === m ? "bg-white/10 text-white" : "text-(--soft) hover:text-white"}`}
          >
            {m ? "SOL, BTC, ETH" : "Any other coin"}
          </button>
        ))}
      </div>
    </div>
  );
}
