"use client";

import { useEffect, useState } from "react";
import { readBoard, type RelayLaunch } from "@/lib/chain/launches";

/**
 * Pump.fun launches from cipher's own relay, about a second after they happen.
 *
 * Polled, every 1.5s, only while the New column is open. /board is a list
 * the relay already holds in memory, so a read costs it nothing — no chain
 * call, no Helius credit — and the browser talks to the relay directly, the
 * same way the live prices do (use-live-marks.ts). With no relay configured,
 * or the relay down, this returns an empty list and the column is Jupiter's
 * alone, exactly as before.
 */
const RELAY = process.env.NEXT_PUBLIC_PRICE_RELAY ?? "";

export function useLaunches(enabled: boolean, intervalMs = 1_500): RelayLaunch[] {
  const [rows, setRows] = useState<RelayLaunch[]>([]);

  useEffect(() => {
    if (!enabled || !RELAY) {
      setRows([]);
      return;
    }
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch(`${RELAY}/board`, { cache: "no-store", signal: AbortSignal.timeout(4_000) });
        if (!res.ok || !alive) return;
        const next = readBoard(await res.json());
        if (alive) setRows(next);
      } catch {
        /* A missed poll keeps the last list. Jupiter's rows are still there. */
      }
    };
    void load();
    const id = setInterval(load, intervalMs);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [enabled, intervalMs]);

  return rows;
}
