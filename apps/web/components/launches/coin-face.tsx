"use client";

import { useState } from "react";
import type { Bead } from "@/lib/beads/rows";

/** The coin's own icon, or its first letter. Never an invented picture. */
export function CoinFace({ b, className = "" }: { b: Bead; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (b.icon && !broken) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={b.icon} alt="" loading="lazy" onError={() => setBroken(true)} className={`block size-full rounded-full bg-slate object-cover ${className}`} />;
  }
  return (
    <span className={`flex size-full items-center justify-center rounded-full bg-slate font-sans text-[12px] font-bold text-ash ${className}`}>
      {(b.symbol || "?").slice(0, 1).toUpperCase()}
    </span>
  );
}
