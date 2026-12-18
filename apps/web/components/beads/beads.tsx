"use client";

import { useState } from "react";
import { AppHeader } from "@/components/nav/app-header";
import { useNow } from "@/components/trade/use-now";
import { useBeads } from "./use-beads";
import { Row, type Col } from "./row";
import "./beads.css";

/**
 * Beads — every new Solana coin, live, in three columns, like Axiom's Pulse.
 *
 *   New Pairs       just created, newest on top, age counting up each second
 *   Final Stretch   still on its curve, past $15K and 1 SOL of fees
 *   Migrated        graduated to a real pool, most recent first
 *
 * The column rules are Axiom's defaults; see lib/beads/rows.ts.
 *
 * A row opens the coin in the terminal (/trade?mint=…), where it can be
 * bought and sold like any other — trading stays in one place, through the
 * one path that runs the safety check and takes cipher's fee.
 *
 * Desktop shows the three side by side. Under lg (a phone at 390px) one
 * column at a time, chosen by tabs at the top.
 */

const COLS: { key: Col; title: string; empty: string }[] = [
  { key: "fresh", title: "New Pairs", empty: "Waiting for the next launch…" },
  { key: "stretch", title: "Final Stretch", empty: "No coin on its curve has passed $15K and 1 SOL of fees right now." },
  { key: "migrated", title: "Migrated", empty: "No graduations heard yet." },
];

export function Beads() {
  const s = useBeads();
  const now = useNow(1000);
  const [tab, setTab] = useState<Col>("fresh");
  /* Axiom's per-column "search by ticker": narrows that column only. */
  const [find, setFind] = useState<Record<Col, string>>({ fresh: "", stretch: "", migrated: "" });
  const rows = (c: Col) => {
    const q = find[c].trim().toLowerCase();
    return q ? s[c].filter((b) => b.symbol.toLowerCase().includes(q) || b.name.toLowerCase().includes(q) || b.mint === find[c].trim()) : s[c];
  };

  return (
    <div className="flex h-dvh flex-col gap-2 p-2 sm:px-3">
      <AppHeader />

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-1 pt-1">
        <div className="flex items-baseline gap-3">
          <h1 className="font-sans text-[22px] font-bold tracking-tight text-champagne">Beads</h1>
          <span className="hidden font-sans text-[12.5px] text-ash sm:inline">Every new Solana coin, from launch to graduation.</span>
        </div>
        <Status live={s.live} failed={s.failed} />
      </div>

      {/* Phone: one column at a time. */}
      <div className="flex shrink-0 gap-1 rounded-xl border border-line bg-panel p-1 lg:hidden">
        {COLS.map((c) => (
          <button
            key={c.key}
            onClick={() => setTab(c.key)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold ${
              tab === c.key ? "bg-line text-champagne" : "text-ash"
            }`}
          >
            {c.title} <span className="text-mute">{s[c.key].length}</span>
          </button>
        ))}
      </div>

      <main className="grid min-h-0 flex-1 grid-cols-1 gap-2 lg:grid-cols-3">
        {COLS.map((c) => (
          <section
            key={c.key}
            className={`${tab === c.key ? "flex" : "hidden"} min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-ink lg:flex`}
          >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-3 py-2.5">
              <h2 className="flex shrink-0 items-center gap-2 font-sans text-[16px] font-bold text-champagne">
                {c.title}
                <span className="rounded-full bg-line px-1.5 py-px text-[11px] font-semibold text-ash">{rows(c.key).length}</span>
              </h2>
              <input
                value={find[c.key]}
                onChange={(e) => setFind((f) => ({ ...f, [c.key]: e.target.value }))}
                placeholder="⌕ Search by ticker"
                className="w-36 min-w-0 rounded-lg border border-line bg-ink px-2.5 py-1.5 text-[12px] text-champagne placeholder:text-mute focus:border-action focus:outline-none"
              />
            </div>
            <ul className="min-h-0 flex-1 overflow-y-auto">
              {rows(c.key).length === 0 ? (
                <li className="px-3 py-6 text-center text-sm text-mute">
                  {find[c.key].trim()
                    ? `Nothing in ${c.title} matches “${find[c.key].trim()}”.`
                    : s.failed
                      ? "Coin lists could not be reached. Retrying."
                      : c.empty}
                </li>
              ) : (
                rows(c.key).map((b) => <Row key={b.mint} b={b} now={now} column={c.key} />)
              )}
            </ul>
          </section>
        ))}
      </main>
    </div>
  );
}

function Status({ live, failed }: { live: boolean; failed: boolean }) {
  /* Says what is true about the feed. A frozen list never wears "Live". */
  if (live) {
    return (
      <span className="flex items-center gap-1.5 text-xs text-up">
        <span className="h-2 w-2 animate-pulse rounded-full bg-up" /> Live
      </span>
    );
  }
  return (
    <span className="text-xs text-mute">
      {failed ? "Offline" : "Launch feed down — showing Jupiter's lists, seconds behind"}
    </span>
  );
}
