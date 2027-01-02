"use client";

import { useEffect, useMemo, useState } from "react";
import type { Mark } from "@/components/trade/sol-prices";
import { openRelay } from "./relay-stream";
import { liveRatio, movedChange } from "@/lib/live/overlay";

/**
 * Live prices from cipher's relay, laid over the five-second Jupiter poll.
 *
 * sol-prices.tsx stays the one place every price on screen comes from; this
 * only changes what it hands out. For a mint the relay prices (any Pump.fun
 * curve, any PumpSwap pool) the dollar price and its slot come from the
 * relay, the moment a trade lands. Everything else (24h change, liquidity,
 * and every coin the relay does not price, like SOL itself) stays Jupiter's.
 *
 * If the relay is not configured, its line is down, or it reports one of
 * its own feeds down, the poll's own prices pass through untouched: the
 * screen is never worse than before.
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
  /* True only while the line is up AND the relay says its chain feed and its
     SOL rate are both fresh (relay-stream.ts). Anything else: Jupiter's prices. */
  const [trusted, setTrusted] = useState(false);

  useEffect(() => {
    if (!RELAY || !wanted) return;
    let pending: Record<string, Live> = {};
    let timer: ReturnType<typeof setTimeout> | null = null;
    const close = openRelay(RELAY, `/prices?mints=${wanted}`, {
      onHealth: (h) => setTrusted(!!h && h.prices && h.solUsd),
      on: {
        message: (d) => {
          if (!Array.isArray(d)) return;
          for (const p of d as { m: string; usd: number; slot: number }[]) {
            if (typeof p?.m === "string" && typeof p.usd === "number" && Number.isFinite(p.usd) && p.usd > 0 && typeof p.slot === "number") {
              pending[p.m] = { usd: p.usd, slot: p.slot };
            }
          }
          timer ??= setTimeout(() => {
            timer = null;
            const batch = pending;
            pending = {};
            setLive((prev) => ({ ...prev, ...batch }));
          }, BATCH_MS);
        },
      },
    });
    return () => {
      close();
      if (timer) clearTimeout(timer);
      setTrusted(false);
    };
  }, [wanted]);

  return useMemo(() => {
    if (!trusted) return base;
    const watched = new Set(wanted.split(","));
    const marks = { ...base.marks };
    for (const [mint, p] of Object.entries(live)) {
      /* A mint nobody is showing any more keeps no live override. */
      if (!watched.has(mint)) continue;
      const b = base.marks[mint];
      /* NEWEST SLOT WINS. Both numbers carry the chain slot they were read
         at; a relay price older than Jupiter's (a quiet token, a lagging
         line) gives way rather than paint over a fresher one. */
      if (b && b.blockId > p.slot) continue;
      /* The 24h change moves with the price: it is measured from a fixed
         opening price, so it scales by the same ratio (lib/live/overlay.ts). */
      const r = b ? liveRatio(b.usd, p.usd) : null;
      const change24h = b ? (r === null ? b.change24h : (movedChange(b.change24h, r) ?? b.change24h)) : 0;
      marks[mint] = { usd: p.usd, change24h, blockId: p.slot, liquidityUsd: b?.liquidityUsd ?? null };
    }
    return { ...base, marks };
  }, [base, live, trusted, wanted]);
}
