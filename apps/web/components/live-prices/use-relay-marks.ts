"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { openRelay } from "./relay-stream";
import type { TokenInfo } from "@/lib/chain/tokens";
import { liveToken } from "@/lib/live/overlay";
import { addToAll, rebaseAll, withFlows, type Flows } from "@/lib/live/token-flow";
import type { RelayLine } from "@/lib/beads/live-flow";

/**
 * The relay's dollar price for each coin in a list, the moment a trade lands.
 *
 * For lists that are not the coin page (Discover, the home coin panels):
 * they fetch Jupiter's records every 20 seconds and lay these prices over
 * them with lib/live/overlay.ts. The coin page has its own feed
 * (sol-prices.tsx + use-live-marks.ts) and does not use this.
 *
 * Only coins on a Pump.fun curve or a PumpSwap pool get a price; for every
 * other coin the relay says nothing and the list keeps Jupiter's figure.
 * Empty whenever the relay is not configured, its line is down, or it
 * reports its own chain feed or SOL rate down: the screen is then exactly
 * what it was before this file existed.
 */
const RELAY = process.env.NEXT_PUBLIC_PRICE_RELAY ?? "";
/** The relay refuses more per screen (relay.ts MAX_PER_SCREEN). */
export const RELAY_MAX = 100;
/* A busy coin trades several times a frame; paint the newest each 100ms. */
const BATCH_MS = 100;

export function useRelayMarks(mints: string[], onTrades?: (lines: RelayLine[]) => void): Record<string, number> {
  /* A ref, so a new callback each render does not reopen the line. */
  const tradesRef = useRef(onTrades);
  tradesRef.current = onTrades;
  /* Sorted and joined: a list rebuilt in a new order is not a new line. */
  const wanted = useMemo(() => [...new Set(mints)].slice(0, RELAY_MAX).sort().join(","), [mints]);
  const [live, setLive] = useState<Record<string, { usd: number; slot: number }>>({});
  const [trusted, setTrusted] = useState(false);

  useEffect(() => {
    if (!RELAY || !wanted) return;
    let pending: Record<string, { usd: number; slot: number }> = {};
    /* Every line carrying a trade, in order: trades are summed, never replaced. */
    let trades: RelayLine[] = [];
    let timer: ReturnType<typeof setTimeout> | null = null;
    const close = openRelay(RELAY, `/prices?mints=${wanted}`, {
      onHealth: (h) => setTrusted(!!h && h.prices && h.solUsd),
      on: {
        message: (d) => {
          if (!Array.isArray(d)) return;
          for (const p of d as { m: string; usd: number; slot: number }[]) {
            if (typeof p?.m !== "string" || typeof p.usd !== "number" || !Number.isFinite(p.usd) || p.usd <= 0) continue;
            const slot = typeof p.slot === "number" ? p.slot : 0;
            /* Older than what is waiting: a re-send, not news. */
            if ((pending[p.m]?.slot ?? -1) > slot) continue;
            pending[p.m] = { usd: p.usd, slot };
            const l = p as unknown as RelayLine;
            if (l.b || l.s) trades.push(l);
          }
          timer ??= setTimeout(() => {
            timer = null;
            const batch = pending;
            pending = {};
            const seen = trades;
            trades = [];
            if (seen.length) tradesRef.current?.(seen);
            setLive((prev) => {
              const next = { ...prev };
              for (const [m, p] of Object.entries(batch)) if ((prev[m]?.slot ?? -1) <= p.slot) next[m] = p;
              return next;
            });
          }, BATCH_MS);
        },
      },
    });
    /* Neither the prices nor the trust are cleared here. The list changes
       every 20 seconds as Jupiter re-ranks it, and clearing would flash every
       row back to Jupiter's figure for the two seconds the new line takes to
       vouch for itself. A coin that left the list is simply never looked up;
       a line that goes down reports null health and trust goes with it. */
    return () => {
      close();
      if (timer) clearTimeout(timer);
    };
  }, [wanted]);

  return useMemo(() => {
    if (!trusted) return {};
    const out: Record<string, number> = {};
    for (const [m, p] of Object.entries(live)) out[m] = p.usd;
    return out;
  }, [live, trusted]);
}

/**
 * A short list of Jupiter records with the relay laid over them: the live
 * price (lib/live/overlay.ts) and every trade since Jupiter's last read,
 * added to volume and buy/sell counts in each window (lib/live/token-flow.ts).
 *
 * The list a panel has already chosen and ordered: choosing again on live
 * figures would reorder the rows every second.
 */
export function useLiveRows(tokens: TokenInfo[]): TokenInfo[] {
  const mints = useMemo(() => tokens.map((t) => t.mint), [tokens]);
  const [flows, setFlows] = useState<Record<string, Flows>>({});
  const live = useRelayMarks(mints, (lines) =>
    setFlows((prev) => {
      const next = { ...prev };
      for (const l of lines) next[l.m] = addToAll(next[l.m], l);
      return next;
    }),
  );

  /* Jupiter's record for a coin is a new object each time it is read: the
     moment to floor what was shown and start counting again. */
  const last = useRef(new Map<string, TokenInfo>());
  useEffect(() => {
    const now = Date.now();
    const moved: [string, TokenInfo][] = [];
    for (const t of tokens) {
      const was = last.current.get(t.mint);
      if (was && was !== t) moved.push([t.mint, was]);
      last.current.set(t.mint, t);
    }
    if (last.current.size > 2_000) last.current = new Map(tokens.map((t) => [t.mint, t]));
    if (moved.length === 0) return;
    setFlows((prev) => {
      let next: Record<string, Flows> | null = null;
      for (const [m, was] of moved) {
        const f = rebaseAll(prev[m], was, now);
        if (!f) continue;
        next ??= { ...prev };
        next[m] = f;
      }
      return next ?? prev;
    });
  }, [tokens]);

  return useMemo(() => {
    const now = Date.now();
    let changed = false;
    const out = tokens.map((t) => {
      /* No live price means the relay is not vouching for itself: no trades either. */
      if (live[t.mint] === undefined) return t;
      const n = liveToken(withFlows(t, flows[t.mint], now), live[t.mint]);
      if (n !== t) changed = true;
      return n;
    });
    return changed ? out : tokens;
  }, [tokens, live, flows]);
}
