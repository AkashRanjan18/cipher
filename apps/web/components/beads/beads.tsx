"use client";

import { useState } from "react";
import { AppHeader } from "@/components/nav/app-header";
import { useNow } from "@/components/trade/use-now";
import { useBeads } from "./use-beads";
import { Row, type Col } from "./row";
import { useVerified, VerifiedRow } from "./verified";
import "./beads.css";

/**
 * Beads — every new Solana coin, live, in four columns, like Axiom's Pulse.
 *
 *   New pairs        just created, newest on top, age counting up each second
 *   Bonding curve    still on its curve, past $15K and 1 SOL of fees
 *   Migrated         graduated to a real pool, most recent first
 *   Cipher verified  the coins that pass cipher's safety rule (26 Dec 2026)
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

type Column = Col | "verified";

const COLS: { key: Column; title: string; empty: string }[] = [
  { key: "fresh", title: "New pairs", empty: "Waiting for the next launch…" },
  { key: "stretch", title: "Bonding curve", empty: "No coin on its curve has passed $15K and 1 SOL of fees right now." },
  { key: "migrated", title: "Migrated", empty: "No graduations heard yet." },
  { key: "verified", title: "Cipher verified", empty: "No coin passes every check right now." },
];

export function Beads() {
  const s = useBeads();
  const now = useNow(1000);
  const verified = useVerified();
  const [tab, setTab] = useState<Column>("fresh");
  /* Axiom's per-column "search by ticker": narrows that column only. */
  const [find, setFind] = useState<Record<Column, string>>({ fresh: "", stretch: "", migrated: "", verified: "" });
  const match = (c: Column) => {
    const q = find[c].trim().toLowerCase();
    return (b: { symbol: string; name: string; mint: string }) =>
      !q || b.symbol.toLowerCase().includes(q) || b.name.toLowerCase().includes(q) || b.mint === find[c].trim();
  };
  const rows = (c: Col) => s[c].filter(match(c));
  const vrows = verified.tokens.filter(match("verified"));
  const count = (c: Column) => (c === "verified" ? vrows.length : rows(c).length);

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
            {c.title} <span className="text-mute">{count(c.key)}</span>
          </button>
        ))}
      </div>

      <main className="grid min-h-0 flex-1 grid-cols-1 gap-2 lg:grid-cols-2 2xl:grid-cols-[1fr_1fr_1fr_270px]">
        {COLS.map((c) => (
          <section
            key={c.key}
            className={`${tab === c.key ? "flex" : "hidden"} min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-ink lg:flex`}
          >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-3 py-2.5">
              <h2 className="flex shrink-0 items-center gap-2 font-sans text-[16px] font-bold text-champagne">
                {c.title}
                <span className="rounded-full bg-line px-1.5 py-px text-[11px] font-semibold text-ash">{count(c.key)}</span>
              </h2>
              <input
                value={find[c.key]}
                onChange={(e) => setFind((f) => ({ ...f, [c.key]: e.target.value }))}
                placeholder="⌕ Search"
                className="w-32 min-w-0 rounded-lg border border-line bg-ink px-2.5 py-1.5 text-[12px] text-champagne placeholder:text-mute focus:border-action focus:outline-none"
              />
            </div>
            <ul className="min-h-0 flex-1 overflow-y-auto">
              {count(c.key) === 0 ? (
                <li className="px-3 py-6 text-center text-sm text-mute">
                  {find[c.key].trim()
                    ? `Nothing in ${c.title} matches “${find[c.key].trim()}”.`
                    : (c.key === "verified" ? verified.failed : s.failed)
                      ? "Coin lists could not be reached. Retrying."
                      : c.key === "verified" && !verified.loaded
                        ? "Loading…"
                        : c.empty}
                </li>
              ) : c.key === "verified" ? (
                vrows.map((t) => <VerifiedRow key={t.mint} t={t} />)
              ) : (
                rows(c.key).map((b) => <Row key={b.mint} b={b} now={now} column={c.key as Col} />)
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
