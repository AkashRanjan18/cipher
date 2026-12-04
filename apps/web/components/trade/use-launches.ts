"use client";

import { useEffect, useMemo, useState } from "react";
import { readBoard, type RelayLaunch } from "@/lib/chain/launches";
import { openRelay } from "@/components/live-prices/relay-stream";

/**
 * Pump.fun launches from cipher's own relay, the moment they happen.
 *
 * PUSHED, not polled: the relay sends the whole list on connect and then
 * each launch as PumpPortal reports it. relay-stream.ts keeps the line up
 * through relay restarts and dead connections.
 *
 * TRUSTED ONLY WHILE THE RELAY VOUCHES FOR IT. Every 2s the relay says
 * whether its launch feed is alive. If it is not — or the line itself is down
 * — this returns nothing and the New column is Jupiter's alone, as it was
 * before the relay existed. A frozen list is never shown as a live one: that
 * is exactly what happened for 34 hours on 3-4 Dec 2026.
 */
const RELAY = process.env.NEXT_PUBLIC_PRICE_RELAY ?? "";

/* Past this a launch is Jupiter's to list; the relay row only covers the gap. */
const KEEP_MS = 30 * 60_000;

export function useLaunches(enabled: boolean): RelayLaunch[] {
  const [rows, setRows] = useState<RelayLaunch[]>([]);
  const [trusted, setTrusted] = useState(false);

  useEffect(() => {
    if (!enabled || !RELAY) return;
    const close = openRelay(RELAY, "/board/stream", {
      onHealth: (h) => setTrusted(!!h && h.launches),
      on: {
        board: (d) => setRows(readBoard(d)),
        launch: (d) => {
          const [r] = readBoard({ new: [d] });
          if (r) setRows((prev) => [r, ...prev.filter((x) => x.mint !== r.mint)].slice(0, 100));
        },
        graduated: (d) => {
          const mint = (d as { mint?: unknown })?.mint;
          if (typeof mint === "string") setRows((prev) => prev.filter((x) => x.mint !== mint));
        },
      },
    });
    return () => {
      close();
      setTrusted(false);
      setRows([]);
    };
  }, [enabled]);

  return useMemo(() => {
    if (!trusted) return [];
    const cutoff = Date.now() - KEEP_MS;
    return rows.filter((r) => r.seenAt >= cutoff);
  }, [rows, trusted]);
}
