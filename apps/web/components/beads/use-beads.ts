"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { openRelay } from "@/components/live-prices/relay-stream";
import { poll } from "@/components/trade/poll";
import { readBoard } from "@/lib/chain/launches";
import type { BeadToken } from "@/lib/beads/rows";
import { beadToken, mergeToken } from "@/lib/beads/jupiter";
import { columns, type Columns, type RelayGraduated, type RelayNew } from "@/lib/beads/rows";
import { recall, remember } from "@/lib/cache/screen-cache";
import { activity } from "@/lib/beads/rows";
import { addLine, rebase, type Flow, type RelayLine } from "@/lib/beads/live-flow";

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
/* How old a remembered board may be and still open the page (screen-cache.ts). */
const RECALL_MS = 60_000;

/* The first board read starts the moment this file loads, not after the page
   has drawn and every hook has run: on the live site that was a second of
   nothing on screen before the first request left (measured 2 Jan 2027). */
let early: { at: number; p: Promise<BeadToken[] | null> } | null = null;
function firstBoard(): Promise<BeadToken[] | null> {
  if (early && Date.now() - early.at < 3_000) {
    const p = early.p;
    early = null;
    return p;
  }
  return readBoard3();
}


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

if (typeof window !== "undefined") early = { at: Date.now(), p: readBoard3() };

export interface BeadsState extends Columns {
  /** The relay's launch line is up and vouching for itself. */
  live: boolean;
  /** Something failed to load and nothing is on screen because of it. */
  failed: boolean;
  /** This visit has read the board itself; until then it shows the remembered one. */
  current: boolean;
}

export function useBeads(): BeadsState {
  /* Opened with the last board seen, if it is under a minute old. */
  const [launches, setLaunches] = useState<RelayNew[]>(() => recall("beads:launches", RECALL_MS) ?? []);
  const [graduations, setGraduations] = useState<RelayGraduated[]>(() => recall("beads:grads", RECALL_MS) ?? []);
  const [jupiter, setJupiter] = useState<Record<string, BeadToken>>(() => recall("beads:jupiter", RECALL_MS) ?? {});
  const [livePrices, setLivePrices] = useState<Record<string, number>>({});
  /* Trades the relay saw since Jupiter's last read, by mint (live-flow.ts). */
  const [flow, setFlow] = useState<Record<string, Flow>>({});
  const [solUsd, setSolUsd] = useState<number | null>(() => recall("beads:sol", RECALL_MS));
  const [trusted, setTrusted] = useState(() => recall<boolean>("beads:trusted", RECALL_MS) ?? false);
  /* True once this visit has its own board, not only the remembered one. */
  const [current, setCurrent] = useState(false);
  useEffect(() => remember("beads:launches", launches), [launches]);
  useEffect(() => remember("beads:grads", graduations), [graduations]);
  useEffect(() => remember("beads:jupiter", jupiter), [jupiter]);
  useEffect(() => void (solUsd !== null && remember("beads:sol", solUsd)), [solUsd]);
  useEffect(() => void (trusted && remember("beads:trusted", true)), [trusted]);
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
    let first = true;
    const load = async () => {
      const got = await (first ? firstBoard() : readBoard3());
      first = false;
      if (!alive) return;
      setFailed(!got);
      if (!got) return;
      setCurrent(true);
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
    () => columns({ launches: trusted ? launches : [], graduations: trusted ? graduations : [], jupiter, live: livePrices, flow, solUsd, now: Date.now() }),
    [launches, graduations, jupiter, livePrices, flow, solUsd, trusted],
  );

  /* ---- details for every coin on screen, from Jupiter, every 5s ---- */
  const shown = useMemo(
    () => [...raw.fresh, ...raw.stretch, ...raw.migrated].map((b) => b.mint),
    [raw],
  );
  const shownRef = useRef<string[]>([]);
  shownRef.current = shown;
  const detailsNow = useRef<(only?: string[]) => void>(() => {});
  useEffect(() => {
    let alive = true;
    const load = async (only?: string[]) => {
      const mints = only ?? shownRef.current;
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
    detailsNow.current = (only) => void load(only);
    const stop = poll(() => void load(), 5_000);
    return () => {
      alive = false;
      detailsNow.current = () => {};
      stop();
    };
  }, []);

  /* A coin on screen Jupiter's board has not described yet — a graduation
     heard on the relay a second ago — is asked about at once, not at the
     next five-second pass. That wait was the "?" in Graduation. */
  const unknown = useMemo(() => shown.filter((m) => !jupiter[m]).sort().join(","), [shown, jupiter]);
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!unknown) return;
    const todo = unknown.split(",").filter((m) => !asked.current.has(m));
    if (todo.length === 0) return;
    const t = setTimeout(() => {
      for (const m of todo) asked.current.add(m);
      if (asked.current.size > 2_000) asked.current.clear();
      detailsNow.current(todo);
    }, 150);
    return () => clearTimeout(t);
  }, [unknown]);

  /* A new Jupiter read of a coin: what its row showed becomes the floor and
     the trade count starts again from the read (live-flow.ts). */
  const lastJupiter = useRef(jupiter);
  useEffect(() => {
    const before = lastJupiter.current;
    lastJupiter.current = jupiter;
    const now = Date.now();
    setFlow((prev) => {
      let next: Record<string, Flow> | null = null;
      for (const m of Object.keys(prev)) {
        const was = before[m];
        if (!jupiter[m] || jupiter[m] === was) continue;
        next ??= { ...prev };
        const r = rebase(prev[m], was ? activity(was) : { volumeUsd: null, netBuyUsd: null, buys: null, sells: null }, now);
        if (r) next[m] = r;
      }
      return next ?? prev;
    });
  }, [jupiter]);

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
    let lines: RelayLine[] = [];
    let timer: ReturnType<typeof setTimeout> | null = null;
    const close = openRelay(RELAY, `/prices?mints=${wanted}`, {
      onHealth: () => {},
      on: {
        message: (d) => {
          if (!Array.isArray(d)) return;
          for (const p of d as RelayLine[]) {
            if (typeof p?.m === "string" && typeof p.usd === "number" && Number.isFinite(p.usd) && p.usd > 0) {
              pending[p.m] = p.usd;
              lines.push(p);
            }
          }
          /* Batched: a busy coin can trade several times a frame. */
          timer ??= setTimeout(() => {
            timer = null;
            const batch = pending;
            pending = {};
            const got = lines;
            lines = [];
            setFlow((prev) => {
              const keep = new Set(wanted.split(","));
              const next: Record<string, Flow> = {};
              for (const [m, v] of Object.entries(prev)) if (keep.has(m)) next[m] = v;
              for (const l of got) next[l.m] = addLine(next[l.m], l);
              return next;
            });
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

  return { ...raw, live: trusted, failed, current };
}
