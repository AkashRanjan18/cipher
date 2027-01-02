"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AppHeader } from "@/components/nav/app-header";
import { DISCOVER_LISTS } from "@/components/nav/top-nav";
import { poll } from "@/components/trade/poll";
import { MAJOR_MINTS } from "@/lib/discover/majors";
import { displayCap, type TokenInfo } from "@/lib/chain/tokens";
import { cipherVerified, merge, trending } from "@/lib/discover/rank";
import { gainers, majorList, trendingNow } from "@/lib/discover/lists";
import { FRAMES, line, matches, type Frame } from "@/lib/discover/view";
import { Table } from "./table";
import { useRelayMarks, RELAY_MAX } from "@/components/live-prices/use-relay-marks";
import { liveToken } from "@/lib/live/overlay";

type List = (typeof DISCOVER_LISTS)[number]["key"];

/**
 * DISCOVER: the trader's front page.
 *
 *   header      Cipher + the four places · search · account   (components/nav)
 *   toolbar     the three lists · the timeframe · a filter
 *   table       components/discover/table.tsx
 *
 * No title, list blurb or overview cards above the toolbar, and larger
 * type (2 Jan 2027, the user).
 *
 * As wide as Beads (1720px), so the table fills the page the way the
 * trenches screens do (31 Dec 2026, the user).
 */

/** Jupiter's top traded and top organic coins, ~200, through /api/discover's shared cache. */
function usePool() {
  const [s, set] = useState({ tokens: [] as TokenInfo[], loaded: false, failed: false, at: 0 });
  useEffect(() => {
    let alive = true;
    const get = (feed: string) =>
      fetch(`/api/discover?feed=${feed}&limit=100`)
        .then((r) => (r.ok ? r.json() : null))
        .then((b: { tokens?: TokenInfo[] } | null) => b?.tokens ?? null)
        .catch(() => null);
    const load = async () => {
      /* "new" too, so Trending and Gainers can find a coin hours old. */
      const [a, b, c] = await Promise.all([get("traded"), get("organic"), get("new")]);
      if (!alive) return;
      /* A failed poll keeps the last good list on screen. */
      if (!a && !b && !c) return set((p) => ({ ...p, loaded: true, failed: p.tokens.length === 0 }));
      set({ tokens: merge(a ?? [], b ?? [], c ?? []), loaded: true, failed: false, at: Date.now() });
    };
    void load();
    const stop = poll(load, 20_000);
    return () => {
      alive = false;
      stop();
    };
  }, []);
  return s;
}

/* lib/discover/majors.ts, with Jupiter's full record for each from
   /api/beads. Shown largest market cap first, as fomo does. */

function useMajorTokens(on: boolean) {
  const [s, set] = useState({ tokens: [] as TokenInfo[], loaded: false, at: 0 });
  useEffect(() => {
    if (!on) return;
    let alive = true;
    const load = () =>
      fetch(`/api/beads?mints=${MAJOR_MINTS.join(",")}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((b: { tokens?: TokenInfo[] } | null) => {
          if (!alive || !b?.tokens) return;
          const by = new Map(b.tokens.map((t) => [t.mint, t]));
          const tokens = MAJOR_MINTS.map((m) => by.get(m)).filter((t): t is TokenInfo => !!t);
          tokens.sort((a, b) => (displayCap(b) ?? 0) - (displayCap(a) ?? 0));
          set({ tokens, loaded: true, at: Date.now() });
        })
        .catch(() => {});
    void load();
    const stop = poll(load, 15_000);
    return () => {
      alive = false;
      stop();
    };
  }, [on]);
  return s;
}

export function Discover() {
  const q = useSearchParams();
  const router = useRouter();
  const asked = q?.get("list");
  const list: List = DISCOVER_LISTS.some((l) => l.key === asked) ? (asked as List) : "top";
  const [frame, setFrame] = useState<Frame>("24h");
  const [find, setFind] = useState("");

  const pool = usePool();
  const majors = useMajorTokens(list === "major");

  const ranked = useMemo(
    () => ({
      /* Top keeps the old trending pool (liquidity and volume together),
         re-ranked on volume in the window below. */
      top: trending(pool.tokens),
      trending: trendingNow(pool.tokens, frame),
      gainers: gainers(pool.tokens, frame),
      major: majorList(majors.tokens, pool.tokens),
      verified: cipherVerified(pool.tokens),
    }),
    [pool.tokens, majors.tokens, frame],
  );
  const source = ranked[list];
  const loading = list === "major" ? !majors.loaded : !pool.loaded;
  const at = list === "major" ? majors.at : pool.at;

  const base = useMemo(() => {
    let all = source.map((t, i) => line(t, i + 1, frame));
    if (list === "top") all = all.sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0)).map((l, i) => ({ ...l, rank: i + 1 }));
    return all.filter((l) => matches(l.token, find));
  }, [source, frame, find, list]);

  /* Live prices for the rows at the top, the moment a trade lands
     (components/live-prices/use-relay-marks.ts). The ORDER stays the one
     Jupiter's figures gave, so rows do not jump about every second; only
     the price, the cap and the change move. */
  const shownMints = useMemo(() => base.slice(0, RELAY_MAX).map((l) => l.token.mint), [base]);
  const live = useRelayMarks(shownMints);
  const lines = useMemo(
    () => base.map((l) => (live[l.token.mint] === undefined ? l : { ...line(liveToken(l.token, live[l.token.mint]), l.rank, frame) })),
    [base, live, frame],
  );

  return (
    <div className="min-h-dvh">
      <div className="mx-auto flex w-full max-w-[1920px] flex-col gap-3 p-2 sm:px-4 sm:pt-3">
        <AppHeader />

        {/* Toolbar, laid out like the trenches screens (2 Jan 2027, the
            user's reference): the chain, the lists as plain words (no
            symbols, the user), then the windows as one pill, filter on the right. */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1">
          {/* Cipher is Solana only, so this is a label, not a menu. */}
          <span className="flex h-10 items-center gap-2 rounded-full border border-line px-3.5 font-sans text-[15px] font-semibold text-champagne">
            <img src="/coins/SOL.png" alt="" width={20} height={20} className="rounded-full" />
            SOL
          </span>

          <nav className="no-scrollbar flex min-w-0 items-center gap-5 overflow-x-auto">
            {DISCOVER_LISTS.map((l) => (
              <button
                key={l.key}
                onClick={() => router.replace(`/discover?list=${l.key}`, { scroll: false })}
                aria-pressed={list === l.key}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap font-sans text-[18px] transition-colors ${
                  list === l.key ? "font-bold text-champagne" : "font-semibold text-mute hover:text-ash"
                }`}
              >
                {l.label}
              </button>
            ))}
          </nav>

          <div className="flex h-10 items-center rounded-full border border-line p-1">
            {FRAMES.map((f) => (
              <button
                key={f}
                onClick={() => setFrame(f)}
                aria-pressed={frame === f}
                className={`h-full rounded-full px-4 font-sans text-[15px] transition-colors ${
                  frame === f ? "bg-line font-bold text-champagne" : "font-medium text-mute hover:text-ash"
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          <div className="ml-auto flex items-center gap-4">
            <input
              value={find}
              onChange={(e) => setFind(e.target.value)}
              placeholder="Filter by name or address"
              className="h-10 w-full min-w-0 rounded-full border border-line bg-transparent px-4 font-sans text-[15px] text-champagne outline-none placeholder:text-mute focus:border-action sm:w-64"
            />
            <Updated at={at} failed={pool.failed && list !== "major"} />
          </div>
        </div>

        <Table
          frame={frame}
          lines={lines}
          loading={loading}
          empty={find ? `Nothing in this list matches “${find}”.` : pool.failed ? "Couldn’t reach the token feed. Trying again." : "No coin passes this list’s rules right now."}
        />

        <p className="px-1 pb-6 font-sans text-[12.5px] text-mute">
          Price, market cap and change move with each trade for coins on Pump.fun and PumpSwap; everything else is from Jupiter. Change, volume and buys / sells follow the timeframe; the rest is the coin now.
        </p>
      </div>
    </div>
  );
}

/** "Live · 4s ago", ticking. Says so when the feed is down rather than going quiet. */
function Updated({ at, failed }: { at: number; failed: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  if (failed) return <span className="font-sans text-[13.5px] text-down">Feed unreachable — retrying</span>;
  if (!at) return null;
  return (
    <span className="flex items-center gap-1.5 font-sans text-[13.5px] text-ash">
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-up" />
      Live · {Math.max(0, Math.round((now - at) / 1000))}s ago
    </span>
  );
}
