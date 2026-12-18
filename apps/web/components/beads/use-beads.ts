"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { openRelay } from "@/components/live-prices/relay-stream";
import { poll } from "@/components/trade/poll";
import { readBoard } from "@/lib/chain/launches";
import type { BeadToken } from "@/lib/beads/rows";
import { beadToken, mergeToken } from "@/lib/beads/jupiter";
import { columns, type Columns, type RelayGraduated, type RelayNew } from "@/lib/beads/rows";

/**
 * Everything Beads shows, kept live.
 *
 *   relay /board/stream   every Pump.fun launch and graduation, PUSHED the
 *                         moment it happens (the same line the New tab uses)
 *   relay /pulse          the three columns, every 5s, from the relay: Jupiter's
 *                         board filtered to Axiom's rules, plus the relay's
 *                         seven-day Final Stretch memory (apps/indexer/src/
 *                         pulse.ts). Costs Vercel nothing.
 *   /api/beads/board      the same from Jupiter's board alone, through Vercel:
 *                         only when the relay cannot be reached
 *   /api/beads            Jupiter's details for every coin on screen, every
 *                         5s: icon, holders, volume, buys/sells, audit
 *   relay /prices         the chain-read price of the top rows, pushed
 *
 * Everything that refreshes on a timer goes through poll(), so a hidden tab
 * costs nothing (the Vercel lesson of 18 Dec 2026). The two relay streams
 * are pushed by the relay, so they cost the relay a socket, not Vercel.
 */

const RELAY = process.env.NEXT_PUBLIC_PRICE_RELAY ?? "";
/* Rows per column whose price is streamed live. 3 x 20 = the relay's 60 cap. */
const LIVE_PER_COLUMN = 20;
/* The stream is reopened when the watched set changes, but no more often. */
const REOPEN_MS = 4_000;


type Item = { baseAsset?: Record<string, unknown>; bondingCurve?: unknown };

/* The relay first; cipher's own route if the relay is down or stale. The
   relay's answer is raw Jupiter data and is read here with the same parser
   the route uses, so both paths produce identical rows. */
async function readBoard3(): Promise<BeadToken[] | null> {
  if (RELAY) {
    try {
      const r = await fetch(`${RELAY}/pulse`, { cache: "no-store", signal: AbortSignal.timeout(6_000) });
      if (r.ok) {
        const j = (await r.json()) as { fresh?: Item[]; stretch?: Item[]; migrated?: Item[]; updatedAt?: number };
        /* A board the relay has not refreshed for a minute is not live. */
        if (j.updatedAt && Date.now() - j.updatedAt < 60_000) {
          return [...(j.fresh ?? []), ...(j.stretch ?? []), ...(j.migrated ?? [])].flatMap((i) =>
            i.baseAsset ? [beadToken(i.baseAsset, i.bondingCurve)] : [],
          );
        }
      }
    } catch {
      /* fall through to the route */
    }
  }
  const r = await fetch("/api/beads/board").then((x) => (x.ok ? x.json() : null)).catch(() => null);
  return r ? ([...(r.fresh ?? []), ...(r.stretch ?? []), ...(r.migrated ?? [])] as BeadToken[]) : null;
}

export interface BeadsState extends Columns {
  /** The relay's launch line is up and vouching for itself. */
  live: boolean;
  /** Something failed to load and nothing is on screen because of it. */
  failed: boolean;
}

export function useBeads(): BeadsState {
  const [launches, setLaunches] = useState<RelayNew[]>([]);
  const [graduations, setGraduations] = useState<RelayGraduated[]>([]);
  const [jupiter, setJupiter] = useState<Record<string, BeadToken>>({});
  const [livePrices, setLivePrices] = useState<Record<string, number>>({});
  const [solUsd, setSolUsd] = useState<number | null>(null);
  const [trusted, setTrusted] = useState(false);
  const [failed, setFailed] = useState(false);

  /* ---- the relay's board: launches and graduations, pushed ---- */
  useEffect(() => {
    if (!RELAY) return;
    const readGrads = (d: unknown): RelayGraduated[] => {
      const list = (d as { graduated?: unknown })?.graduated;
      if (!Array.isArray(list)) return [];
      return list.filter(
        (g): g is RelayGraduated => !!g && typeof g.mint === "string" && typeof g.graduatedAt === "number",
      );
    };
    const close = openRelay(RELAY, "/board/stream", {
      onHealth: (h) => setTrusted(!!h && h.launches),
      on: {
        board: (d) => {
          setLaunches(readBoard(d));
          setGraduations(readGrads(d));
        },
        launch: (d) => {
          const [r] = readBoard({ new: [d] });
          if (r) setLaunches((prev) => [r, ...prev.filter((x) => x.mint !== r.mint)].slice(0, 200));
        },
        graduated: (d) => {
          const mint = (d as { mint?: unknown })?.mint;
          if (typeof mint !== "string") return;
          setGraduations((prev) => [
            { mint, symbol: null, graduatedAt: Date.now() },
            ...prev.filter((g) => g.mint !== mint),
          ].slice(0, 200));
        },
      },
    });
    return () => {
      close();
      setTrusted(false);
    };
  }, []);

  /* ---- Jupiter's board: the three columns, filtered by Axiom's rules ---- */
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const got = await readBoard3();
      if (!alive) return;
      setFailed(!got);
      if (!got) return;
      /* Rebuilt every pass from what is on screen plus what just arrived, so
         the map cannot grow for as long as the tab stays open. */
      const keep = new Set(shownRef.current);
      setJupiter((prev) => {
        const next: Record<string, BeadToken> = {};
        for (const [m, t] of Object.entries(prev)) if (keep.has(m)) next[m] = t;
        for (const t of got) next[t.mint] = mergeToken(prev[t.mint], t);
        return next;
      });
    };
    void load();
    const stop = poll(() => void load(), 5_000);
    return () => {
      alive = false;
      stop();
    };
  }, []);

  /* Drop live prices for mints that left the screen, and bound the map. */
  const raw = useMemo(
    () => columns({ launches: trusted ? launches : [], graduations: trusted ? graduations : [], jupiter, live: livePrices, solUsd, now: Date.now() }),
    [launches, graduations, jupiter, livePrices, solUsd, trusted],
  );

  /* ---- details for every coin on screen, from Jupiter, every 5s ---- */
  const shown = useMemo(
    () => [...raw.fresh, ...raw.stretch, ...raw.migrated].map((b) => b.mint),
    [raw],
  );
  const shownRef = useRef<string[]>([]);
  shownRef.current = shown;
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const mints = shownRef.current;
      if (mints.length === 0) return;
      const chunks: string[][] = [];
      for (let i = 0; i < mints.length; i += 99) chunks.push(mints.slice(i, i + 99));
      const results = await Promise.allSettled(
        chunks.map((c) => fetch(`/api/beads?mints=${c.join(",")}`).then((r) => (r.ok ? r.json() : null))),
      );
      if (!alive) return;
      const got: Record<string, BeadToken> = {};
      for (const r of results) {
        if (r.status !== "fulfilled" || !r.value) continue;
        if (typeof r.value.solUsd === "number") setSolUsd(r.value.solUsd);
        for (const t of (r.value.tokens ?? []) as BeadToken[]) got[t.mint] = t;
      }
      if (Object.keys(got).length)
        setJupiter((prev) => {
          const next = { ...prev };
          for (const t of Object.values(got)) next[t.mint] = mergeToken(prev[t.mint], t);
          return next;
        });
    };
    const first = setTimeout(() => void load(), 500);
    const stop = poll(() => void load(), 5_000);
    return () => {
      alive = false;
      clearTimeout(first);
      stop();
    };
  }, []);

  /* ---- live prices for the top rows, pushed by the relay ---- */
  const wantedNow = useMemo(
    () =>
      [...raw.fresh.slice(0, LIVE_PER_COLUMN), ...raw.stretch.slice(0, LIVE_PER_COLUMN), ...raw.migrated.slice(0, LIVE_PER_COLUMN)]
        .map((b) => b.mint)
        .sort()
        .join(","),
    [raw],
  );
  const [wanted, setWanted] = useState("");
  const lastOpen = useRef(0);
  useEffect(() => {
    if (wantedNow === wanted) return;
    const wait = Math.max(0, lastOpen.current + REOPEN_MS - Date.now());
    const t = setTimeout(() => {
      lastOpen.current = Date.now();
      setWanted(wantedNow);
    }, wait);
    return () => clearTimeout(t);
  }, [wantedNow, wanted]);

  useEffect(() => {
    if (!RELAY || !wanted) return;
    let pending: Record<string, number> = {};
    let timer: ReturnType<typeof setTimeout> | null = null;
    const close = openRelay(RELAY, `/prices?mints=${wanted}`, {
      onHealth: () => {},
      on: {
        message: (d) => {
          if (!Array.isArray(d)) return;
          for (const p of d as { m: string; usd: number }[]) {
            if (typeof p?.m === "string" && typeof p.usd === "number" && Number.isFinite(p.usd) && p.usd > 0) pending[p.m] = p.usd;
          }
          /* Batched: a busy coin can trade several times a frame. */
          timer ??= setTimeout(() => {
            timer = null;
            const batch = pending;
            pending = {};
            setLivePrices((prev) => {
              const keep = new Set(wanted.split(","));
              const next: Record<string, number> = {};
              for (const [m, v] of Object.entries(prev)) if (keep.has(m)) next[m] = v;
              return { ...next, ...batch };
            });
          }, 250);
        },
      },
    });
    return () => {
      close();
      if (timer) clearTimeout(timer);
    };
  }, [wanted]);

  return { ...raw, live: trusted, failed };
}
