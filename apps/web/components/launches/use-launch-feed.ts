"use client";

import { useEffect, useMemo, useState } from "react";
import { useBeads } from "@/components/beads/use-beads";
import { poll } from "@/components/trade/poll";
import type { Bead } from "@/lib/beads/rows";
import type { LaunchBoard } from "@/lib/launches/board";
import { recall, remember } from "@/lib/cache/screen-cache";

/**
 * The Launches page's coins: two feeds, merged.
 *
 *   relay /launches       every coin Jupiter knows, sliced past its 30-coin
 *                         cap (lib/launches/board.ts, run on the relay so
 *                         the bandwidth is Oracle's, not Vercel's), every
 *                         8 seconds; /api/launches/board, the same code on
 *                         Vercel, when the relay does not answer
 *   Beads' feed           the relay's launches the second they happen, with
 *                         live prices, before Jupiter has read them
 *
 * Where both have a coin, Beads' row wins: it carries the live price. Where
 * the two disagree on the lane, the further-along lane wins, so a coin is
 * never shown twice.
 */

const RELAY = process.env.NEXT_PUBLIC_PRICE_RELAY ?? "";

const get = (url: string) =>
  fetch(url, { cache: "no-store", signal: AbortSignal.timeout(6_000) })
    .then((r) => (r.ok ? (r.json() as Promise<LaunchBoard>) : null))
    .catch(() => null);

const readLaunches = () => (RELAY ? get(`${RELAY}/launches`) : Promise.resolve(null)).then((b) => b ?? get("/api/launches/board"));

/* Started when this file loads, so the board is on its way before the page
   has finished drawing (see the same in components/beads/use-beads.ts). */
let early: { at: number; p: Promise<LaunchBoard | null> } | null =
  typeof window !== "undefined" ? { at: Date.now(), p: readLaunches() } : null;

export interface LaunchFeed {
  fresh: Bead[];
  stretch: Bead[];
  migrated: Bead[];
  live: boolean;
  failed: boolean;
  /** This visit has read a live board; before that the lanes are the remembered one. */
  current: boolean;
}

export function useLaunchFeed(): LaunchFeed {
  const beads = useBeads();
  const [board, setBoard] = useState<LaunchBoard | null>(() => recall("launches:board", 60_000));
  const [failed, setFailed] = useState(false);
  const [current, setCurrent] = useState(false);
  useEffect(() => void (board && remember("launches:board", board)), [board]);

  useEffect(() => {
    let alive = true;
    const load = () => {
      let p: Promise<LaunchBoard | null>;
      if (early && Date.now() - early.at < 3_000) p = early.p;
      else p = readLaunches();
      early = null;
      return p.then((b) => {
          if (!alive) return;
          /* A failed read keeps the last good board on screen. */
          if (b) {
            setBoard(b);
            setCurrent(true);
          }
          setFailed(!b);
        });
    };
    void load();
    const stop = poll(load, 8_000);
    return () => {
      alive = false;
      stop();
    };
  }, []);

  return useMemo(() => {
    const lanes: [Bead[], Bead[], Bead[]] = [[], [], []];
    const at = new Map<string, { lane: number; b: Bead }>();
    const put = (b: Bead, lane: number, preferThis: boolean) => {
      const was = at.get(b.mint);
      if (!was) return void at.set(b.mint, { lane, b });
      at.set(b.mint, { lane: Math.max(was.lane, lane), b: preferThis ? b : was.b });
    };
    (board?.fresh ?? []).forEach((b) => put(b, 0, false));
    (board?.stretch ?? []).forEach((b) => put(b, 1, false));
    (board?.migrated ?? []).forEach((b) => put(b, 2, false));
    beads.fresh.forEach((b) => put(b, 0, true));
    beads.stretch.forEach((b) => put(b, 1, true));
    beads.migrated.forEach((b) => put(b, 2, true));
    /* A coin with no name yet is a graduation heard a moment before anyone
       has described it. It waits off screen for its name (use-beads.ts asks
       at once) rather than sitting in the lane as "?" (2 Jan 2027). */
    for (const { lane, b } of at.values()) if (b.symbol) lanes[lane]!.push(b);
    return {
      fresh: lanes[0],
      stretch: lanes[1],
      migrated: lanes[2],
      live: beads.live || !!board,
      failed: failed && beads.failed,
      current: current || beads.current,
    };
  }, [board, beads, failed, current]);
}
