"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AppHeader } from "@/components/nav/app-header";
import { DISCOVER_LISTS } from "@/components/nav/top-nav";
import { useMajors } from "@/components/trade/use-majors";
import { poll } from "@/components/trade/poll";
import { SOL_MINT } from "@/lib/chain/markets";
import { MAJOR_MINTS } from "@/lib/discover/majors";
import { displayCap, type TokenInfo } from "@/lib/chain/tokens";
import { cipherVerified, merge, trending } from "@/lib/discover/rank";
import { gainers, majorList, trendingNow } from "@/lib/discover/lists";
import { breadth, FRAMES, line, matches, type Frame, type Line } from "@/lib/discover/view";
import { compactUsd, pct, usd } from "@/lib/format";
import { Table } from "./table";

type List = (typeof DISCOVER_LISTS)[number]["key"];

const ABOUT: Record<List, string> = {
  top: "The coins trading the most dollars in the window you pick, largest first. Dollar coins, staked SOL and tokenised stocks left out.",
  trending: "Busiest for their size in the window: real trading (wash loops taken out) as a share of market cap. At least $10K liquidity and enough trades to mean something.",
  gainers: "Biggest price move up in the window, among coins with at least $10K liquidity and enough trades that the move is real.",
  major: "SOL, BTC, ETH and the majors, plus every memecoin that clears the blue-chip bar: 30+ days old, $10M+ market cap, 10,000+ holders, verified, honestly traded. Largest first.",
  verified:
    "Jupiter-verified, no more can be minted, no wallet can be frozen, $100K+ liquidity, 1,000+ holders, real trading, top 10 under half.",
};

/**
 * DISCOVER: the trader's front page.
 *
 *   header      Cipher + the four places · search · account   (components/nav)
 *   overview    SOL, how the list moved, its volume, the biggest mover
 *   toolbar     the three lists · the timeframe · a filter
 *   table       components/discover/table.tsx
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

  const lines = useMemo(() => {
    let all = source.map((t, i) => line(t, i + 1, frame));
    if (list === "top") all = all.sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0)).map((l, i) => ({ ...l, rank: i + 1 }));
    return all.filter((l) => matches(l.token, find));
  }, [source, frame, find, list]);
  const counts: Record<List, number | null> = {
    top: pool.loaded ? ranked.top.length : null,
    trending: pool.loaded ? ranked.trending.length : null,
    gainers: pool.loaded ? ranked.gainers.length : null,
    major: majors.loaded ? ranked.major.length : null,
    verified: pool.loaded ? ranked.verified.length : null,
  };

  return (
    <div className="min-h-dvh">
      <div className="mx-auto flex w-full max-w-[1920px] flex-col gap-3 p-2 sm:px-4 sm:pt-3">
        <AppHeader />

        <div className="flex flex-wrap items-end justify-between gap-2 px-1 pt-2">
          <div>
            <h1 className="font-sans text-[22px] font-bold tracking-tight text-champagne">Discover</h1>
            <p className="mt-0.5 hidden max-w-2xl font-sans text-[12.5px] leading-relaxed text-ash sm:block">{ABOUT[list]}</p>
          </div>
          <Updated at={at} failed={pool.failed && list !== "major"} />
        </div>

        <Overview lines={lines} frame={frame} />

        {/* Toolbar: what to look at, over what window, narrowed by what. */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex w-full rounded-xl border border-line bg-panel p-1 sm:w-auto">
            {DISCOVER_LISTS.map((l) => (
              <button
                key={l.key}
                onClick={() => router.replace(`/discover?list=${l.key}`, { scroll: false })}
                aria-pressed={list === l.key}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-sans text-[13px] font-semibold transition-colors ${
                  list === l.key ? "bg-line text-champagne" : "text-ash hover:text-champagne"
                }`}
              >
                {l.label}
                {counts[l.key] !== null && <span className="text-[11px] font-medium text-mute">{counts[l.key]}</span>}
              </button>
            ))}
          </div>

          <div className="flex rounded-xl border border-line bg-panel p-1">
            {FRAMES.map((f) => (
              <button
                key={f}
                onClick={() => setFrame(f)}
                aria-pressed={frame === f}
                className={`rounded-lg px-2.5 py-1.5 font-sans text-[12.5px] font-semibold transition-colors ${
                  frame === f ? "bg-line text-champagne" : "text-ash hover:text-champagne"
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          <input
            value={find}
            onChange={(e) => setFind(e.target.value)}
            placeholder="Filter by name or address"
            className="h-[38px] min-w-0 flex-1 rounded-xl border border-line bg-panel px-3 font-sans text-[13px] text-champagne outline-none placeholder:text-mute focus:border-action sm:ml-auto sm:w-64 sm:flex-none"
          />
        </div>

        <Table
          lines={lines}
          loading={loading}
          empty={find ? `Nothing in this list matches “${find}”.` : pool.failed ? "Couldn’t reach the token feed. Trying again." : "No coin passes this list’s rules right now."}
        />

        <p className="px-1 pb-6 font-sans text-[11px] text-mute">
          Prices and figures from Jupiter. Change, volume and buys / sells follow the timeframe; the rest is the coin now.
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
  if (failed) return <span className="font-sans text-[12px] text-down">Feed unreachable — retrying</span>;
  if (!at) return null;
  return (
    <span className="flex items-center gap-1.5 font-sans text-[12px] text-ash">
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-up" />
      Live · {Math.max(0, Math.round((now - at) / 1000))}s ago
    </span>
  );
}

/**
 * Four cards over the table: the market's own number (SOL), then how THIS
 * list moved in the chosen window. Every figure is computed from the rows
 * below it, so the cards and the table cannot disagree.
 */
function Overview({ lines, frame }: { lines: Line[]; frame: Frame }) {
  const majors = useMajors();
  const sol = majors.find((m) => m.id === SOL_MINT);
  const b = breadth(lines);
  const moved = b.up + b.down;

  /* A swipeable row on a phone, so the coins start on the first screen. */
  return (
    <div className="no-scrollbar -mx-2 flex gap-2 overflow-x-auto px-2 lg:mx-0 lg:grid lg:grid-cols-4 lg:px-0">
      <Card label="SOL">
        <span className="text-[18px] font-bold text-champagne">{sol ? usd(sol.priceUsd) : "—"}</span>
        {sol && <span className={`text-[12.5px] font-semibold ${sol.change24h >= 0 ? "text-up" : "text-down"}`}>{pct(sol.change24h)} 24h</span>}
      </Card>

      <Card label={`Up / down · ${frame}`}>
        <span className="text-[18px] font-bold">
          <span className="text-up">{b.up}</span>
          <span className="text-mute"> / </span>
          <span className="text-down">{b.down}</span>
        </span>
        {moved > 0 && (
          <span className="mt-1 flex h-1.5 w-full overflow-hidden rounded-full bg-down/70">
            <span className="h-full bg-up" style={{ width: `${(b.up / moved) * 100}%` }} />
          </span>
        )}
      </Card>

      <Card label={`Volume · ${frame}`}>
        <span className="text-[18px] font-bold text-champagne">{b.volume ? compactUsd(b.volume) : "—"}</span>
        <span className="text-[12px] text-ash">across {lines.length} coins</span>
      </Card>

      <Card label={`Biggest move · ${frame}`}>
        {b.mover ? (
          <Link href={`/trade?mint=${b.mover.token.mint}`} className="group flex min-w-0 flex-col">
            <span className="truncate text-[18px] font-bold text-champagne group-hover:underline">{b.mover.token.symbol}</span>
            <span className={`text-[12.5px] font-semibold ${(b.mover.change ?? 0) >= 0 ? "text-up" : "text-down"}`}>{pct(b.mover.change)}</span>
          </Link>
        ) : (
          <span className="text-[18px] font-bold text-mute">—</span>
        )}
      </Card>
    </div>
  );
}

function Card({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-[9.5rem] shrink-0 flex-col gap-0.5 rounded-2xl border border-line bg-panel px-4 py-2.5 font-sans tabular-nums sm:py-3 lg:min-w-0">
      <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-mute">{label}</span>
      {children}
    </div>
  );
}
