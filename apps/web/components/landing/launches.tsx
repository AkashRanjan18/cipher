"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useBeads } from "@/components/beads/use-beads";
import { age } from "@/components/beads/row";
import { compactUsd } from "@/lib/format";
import type { Bead } from "@/lib/beads/rows";

/**
 * "Launching now": the Beads board, live, on the homepage.
 *
 * The same hook the Beads page runs (the relay's launch stream, Jupiter's
 * lists behind it), cut to six coins a column. A trader who scrolls past the
 * hero sees coins that were minted seconds ago appear at the top, with their
 * age counting up. Nothing else on a homepage proves "any coin, from the
 * second it launches" as well as watching it happen.
 *
 * New rows flash once (home-row-in). If the feed fails, it says so; it never
 * shows a stale or invented board.
 */
const COLS: { key: "fresh" | "stretch" | "migrated"; name: string; note: string }[] = [
  { key: "fresh", name: "New pairs", note: "minted in the last minutes" },
  { key: "stretch", name: "Final stretch", note: "close to graduating" },
  { key: "migrated", name: "Migrated", note: "graduated to a full pool" },
];
const PER = 6;
/* Stacked on a phone, three lists of six is two screens of scrolling. */
const PHONE = 3;

export function Launches() {
  const board = useBeads();
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  return (
    <div>
      <div className="mb-5 flex items-center justify-between">
        <p className="mono flex items-center gap-2 text-[12px] text-(--n-mute)">
          <span className={`h-1.5 w-1.5 rounded-full ${board.failed ? "bg-(--down)" : "animate-pulse bg-(--up)"}`} />
          {board.failed ? "Feed unavailable right now" : board.live ? "Streaming from Solana" : "Connecting"}
        </p>
        <Link href="/beads" className="text-[13px] font-medium text-(--n-text) hover:text-white">
          Open Beads →
        </Link>
      </div>

      <div className="grid overflow-hidden rounded-2xl border border-(--n-line) bg-(--n-900) lg:grid-cols-3 lg:divide-x lg:divide-(--n-line)">
        {COLS.map((c) => {
          const rows = board[c.key].slice(0, PER);
          return (
            <div key={c.key} className="border-b border-(--n-line) last:border-b-0 lg:border-b-0">
              <div className="flex items-baseline justify-between border-b border-(--n-line) px-5 py-3.5">
                <p className="text-[14px] font-semibold text-(--n-text)">{c.name}</p>
                <p className="text-[11.5px] text-(--n-mute)">{c.note}</p>
              </div>
              {rows.length === 0
                ? Array.from({ length: PER }, (_, k) => (
                    <div key={k} className={`h-[58px] items-center gap-3 border-b border-(--n-line) px-5 last:border-b-0 ${k >= PHONE ? "hidden lg:flex" : "flex"}`}>
                      <span className="h-8 w-8 animate-pulse rounded-lg bg-white/5" />
                      <span className="h-2 w-24 animate-pulse rounded bg-white/5" />
                    </div>
                  ))
                : rows.map((b, k) => <Line key={b.mint} b={b} now={now} wide={k >= PHONE} />)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Line({ b, now, wide }: { b: Bead; now: number | null; wide: boolean }) {
  return (
    <Link
      href={`/trade?mint=${b.mint}`}
      className={`home-row-in h-[58px] items-center gap-3 border-b border-(--n-line) px-5 transition-colors last:border-b-0 hover:bg-white/[0.06] ${wide ? "hidden lg:flex" : "flex"}`}
    >
      {b.icon ? (
        <img src={b.icon} alt="" width={32} height={32} className="h-8 w-8 shrink-0 rounded-lg object-cover" />
      ) : (
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/5 text-[13px] font-semibold text-(--n-mute)">
          {b.symbol.slice(0, 1)}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13.5px] font-semibold text-(--n-text)">{b.symbol}</p>
        <p className="mono text-[11px] text-(--n-mute)">{age(b.createdAt, now)}</p>
      </div>
      <div className="mono text-right">
        <p className="text-[13px] text-(--n-text)">{b.capUsd ? compactUsd(b.capUsd) : "—"}</p>
        <p className="text-[11px] text-(--n-mute)">{b.holders ? `${b.holders.toLocaleString("en-US")} holders` : "MC"}</p>
      </div>
    </Link>
  );
}
