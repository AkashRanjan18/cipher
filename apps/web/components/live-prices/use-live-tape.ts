"use client";

import { useEffect, useState } from "react";
import { openRelay } from "./relay-stream";
import { keepLive, liveRows, type LiveTrade } from "@/lib/live/tape";

const RELAY = process.env.NEXT_PUBLIC_PRICE_RELAY ?? "";

/**
 * One coin's trades from the relay as they land, for the Trades column
 * (lib/live/tape.ts has the rules). Only while the relay vouches for its
 * chain feed and its SOL rate: a row sized at a stale rate is a wrong row.
 */
export function useLiveTape(mint: string | null): LiveTrade[] {
  const [rows, setRows] = useState<LiveTrade[]>([]);
  useEffect(() => {
    setRows([]);
    if (!RELAY || !mint) return;
    let trusted = false;
    const close = openRelay(RELAY, `/prices?mints=${mint}`, {
      onHealth: (h) => {
        trusted = !!h && h.prices && h.solUsd;
        if (!trusted) setRows([]);
      },
      on: {
        message: (d) => {
          if (!trusted || !Array.isArray(d)) return;
          const now = Date.now();
          const add = d.flatMap((l) => (l?.m === mint && typeof l.usd === "number" ? liveRows(l, now) : []));
          if (add.length) setRows((prev) => keepLive(prev, add, now));
        },
      },
    });
    return close;
  }, [mint]);
  return rows;
}
