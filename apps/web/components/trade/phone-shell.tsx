"use client";

import { useState, type ReactNode } from "react";

/**
 * The terminal on a phone. The SAME parts as the desktop (chart, Sana,
 * ticket, positions, market list), one at a time, chosen from a tab bar at
 * the bottom where a thumb is: how fomo and Axiom lay out their phone sites.
 *
 * Sana stays on screen on every tab but Markets. It is the product, and a
 * sentence should never be two taps away.
 */

type Tab = "chart" | "trade" | "markets" | "positions";

const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  {
    id: "chart",
    label: "Chart",
    icon: <path d="M3 3v18h18M7 15l4-4 3 3 5-6" />,
  },
  {
    id: "trade",
    label: "Trade",
    icon: <path d="M7 4v16M7 4l-3 3M7 4l3 3M17 20V4M17 20l-3-3M17 20l3-3" />,
  },
  {
    id: "markets",
    label: "Markets",
    icon: <path d="M4 6h16M4 12h16M4 18h10" />,
  },
  {
    id: "positions",
    label: "Positions",
    icon: <path d="M4 7h16v12H4zM8 7V5h8v2" />,
  },
];

export function PhoneShell({
  chart,
  details,
  sana,
  trade,
  positions,
  markets,
}: {
  chart: ReactNode;
  /** Holders and swaps, under the chart. */
  details: ReactNode;
  sana: ReactNode;
  trade: ReactNode;
  positions: ReactNode;
  /** Given a "picked" callback, so choosing a coin lands on its chart. */
  markets: (picked: () => void) => ReactNode;
}) {
  const [tab, setTab] = useState<Tab>("chart");

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5">
      {/*
        * One scrolling region, the browser's own: momentum scrolling and
        * pull-to-refresh behave the way a phone expects. overscroll-contain
        * stops a fling at the end from dragging the whole page with it.
        */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-2xl">
        {/* Kept mounted and hidden rather than unmounted, so switching to
            Trade and back does not reload a thousand candles. */}
        <div className={tab === "chart" ? "flex flex-col gap-1.5" : "hidden"}>
          {chart}
          <section className="h-[60dvh] overflow-hidden rounded-2xl border border-line bg-panel">{details}</section>
        </div>
        {tab === "trade" && <div className="flex flex-col gap-1.5">{trade}</div>}
        {tab === "markets" && <div className="flex h-full min-h-[60dvh] flex-col">{markets(() => setTab("chart"))}</div>}
        {tab === "positions" && <div className="flex flex-col gap-1.5">{positions}</div>}
      </div>

      {tab !== "markets" && <div className="shrink-0">{sana}</div>}

      <nav
        className="grid shrink-0 grid-cols-4 rounded-2xl border border-line bg-panel"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom), 0px)" }}
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            aria-current={tab === t.id ? "page" : undefined}
            className={`flex min-h-[52px] flex-col items-center justify-center gap-0.5 font-sans text-[11px] ${
              tab === t.id ? "text-champagne" : "text-mute"
            }`}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              {t.icon}
            </svg>
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
