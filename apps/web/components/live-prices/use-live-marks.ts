"use client";

import { useEffect, useMemo, useState } from "react";
import type { Mark } from "@/components/trade/sol-prices";

/**
 * Live prices from cipher's relay, laid over the five-second Jupiter poll.
 *
 * sol-prices.tsx stays the one place every price on screen comes from; this
 * only changes what it hands out. For a mint the relay prices (any Pump.fun
 * curve, any PumpSwap pool) the dollar price and its slot come from the
 * relay, the moment a trade lands. Everything else (24h change, liquidity,
 * and every coin the relay does not price, like SOL itself) stays Jupiter's.
 *
 * If the relay is not configured, or its stream is down, the poll's own
 * prices pass through untouched: the screen is never worse than before.
 *
 * NEXT_PUBLIC_PRICE_RELAY is the relay's address, e.g. http://localhost:8787.
 */
const RELAY = process.env.NEXT_PUBLIC_PRICE_RELAY ?? "";

/* A busy token can trade several times a frame; render the newest only. */
const BATCH_MS = 50;

interface Live {
  usd: number;
  slot: number;
}

export function useLiveMarks<C extends { marks: Record<string, Mark> }>(base: C, wanted: string): C {
  const [live, setLive] = useState<Record<string, Live>>({});
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!RELAY || !wanted) return;
    const es = new EventSource(`${RELAY}/prices?mints=${wanted}`);
    let pending: Record<string, Live> = {};
    let timer: ReturnType<typeof setTimeout> | null = null;

    es.onopen = () => setOpen(true);
    /* EventSource reconnects by itself; until it does, Jupiter's prices show. */
    es.onerror = () => setOpen(false);
    es.onmessage = (ev) => {
      try {
        for (const p of JSON.parse(ev.data) as { m: string; usd: number; slot: number }[]) {
          if (typeof p.usd === "number" && Number.isFinite(p.usd) && p.usd > 0) pending[p.m] = { usd: p.usd, slot: p.slot };
        }
      } catch {
        return;
      }
      timer ??= setTimeout(() => {
        timer = null;
        const batch = pending;
        pending = {};
        setLive((prev) => ({ ...prev, ...batch }));
      }, BATCH_MS);
    };

    return () => {
      es.close();
      if (timer) clearTimeout(timer);
      setOpen(false);
    };
  }, [wanted]);

  return useMemo(() => {
    if (!open) return base;
    const watched = new Set(wanted.split(","));
    const marks = { ...base.marks };
    for (const [mint, p] of Object.entries(live)) {
      /* A mint nobody is showing any more keeps no live override. */
      if (!watched.has(mint)) continue;
      const b = base.marks[mint];
      marks[mint] = { usd: p.usd, change24h: b?.change24h ?? 0, blockId: p.slot, liquidityUsd: b?.liquidityUsd ?? null };
    }
    return { ...base, marks };
  }, [base, live, open, wanted]);
}
