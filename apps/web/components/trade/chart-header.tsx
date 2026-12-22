"use client";

import { useEffect, useRef, useState } from "react";
import { CoinBar } from "./coin-bar";
import type { TokenInfo } from "@/lib/chain/tokens";
import type { Denom } from "@/lib/chain/denom";
import type { Interval, MarketDef } from "@/lib/market";
import { offsetLabel, offsetMinutes } from "@/lib/tz";
import { ChartTools, Divider } from "./chart-tools";
import { sendChartCommand } from "@/lib/chart/bus";

/**
 * Everything above the candles, laid out the way fomo lays it out.
 *
 * Two rows, and the separation matters:
 *
 *   1. IDENTITY + READINGS — what this is, and what it is doing. Never
 *      interactive except the star.
 *   2. CHART TOOLS — everything that changes how the chart is DRAWN.
 *
 * A third row of overlay checkboxes lived here and is gone with the invented
 * chart markers it filtered.
 *
 * Typography follows fomo exactly: the readings are labelled in SENTENCE case
 * at a readable size, not in tracked-out caps. Caps at 8.5px reads as chrome —
 * something the interface is saying about itself — and these are the numbers
 * you are actually here to look at.
 *
 * Pulled out of terminal.tsx, which was 363 lines and holding the layout, the
 * data fetching, the account header and this. Header markup is the part that
 * changes most often, so it is the part that should not live inside the file
 * that owns the websocket.
 */

export function ChartHeader({
  market,
  icon,
  price,
  marketCap,
  change,
  volumeUsd,
  depthUsd,
  interval,
  onInterval,
  pending,
  denom,
  onDenom,
  canMcap,
  zone,
  onZone,
  onExpand,
  part = "both",
  holders = null,
  mint = null,
  token = null,
}: {
  market: MarketDef;
  /** The token's own icon, for a market that is a mint rather than a pair. */
  icon?: string | null;
  price: number | undefined;
  marketCap: number | null;
  change: number | null;
  volumeUsd: number | null;
  depthUsd: number | null;
  interval: Interval;
  denom: Denom;
  onDenom: (d: Denom) => void;
  /** False when nothing behind the chart has a supply to multiply by. */
  canMcap: boolean;
  /** Which zone the axis is drawn in. Null until the browser reports one. */
  zone: string | null;
  onZone: (z: string) => void;
  /** Given only while the market panel is collapsed. See terminal.tsx. */
  onExpand?: () => void;
  onInterval: (i: Interval) => void;
  pending: boolean;
  /**
   * Which row to draw. The terminal of 21 Dec 2026 (the user's design) puts
   * the coin and its readings in a card of their own above the chart and the
   * tools inside the chart's card, so it draws this twice, once per row.
   */
  part?: "both" | "identity" | "tools";
  /** Holder count, as a fifth reading. Null hides it rather than show a dash. */
  holders?: number | null;
  /** Shown shortened under the name, so two coins called BONK can be told apart. */
  mint?: string | null;
  /** The mint's Jupiter record: holders' shares, authorities, age. */
  token?: TokenInfo | null;
}) {

  return (
    <div className="chead shrink-0">
      {/* ---------------- row 1: the coin and its readings ----------------
          No boxes since 23 Dec 2026 — see coin-bar.tsx. */}
      {part !== "tools" && (
        <CoinBar
          market={market}
          icon={icon}
          mint={mint}
          price={price}
          marketCap={marketCap}
          change={change}
          volumeUsd={volumeUsd}
          depthUsd={depthUsd}
          holders={holders}
          token={token}
          onExpand={onExpand}
        />
      )}

      {/* ---------------- row 2: chart tools ---------------- */}
      {part !== "identity" && (
      <div className="flex min-h-[44px] flex-wrap items-center border-b border-hairline px-2 py-1">
        {/* Bar size, bar style and indicators — see chart-tools.tsx. */}
        <ChartTools interval={interval} onInterval={onInterval} />

        <Divider />

        {/*
          * PRICE / MARKET CAP, and it is a real toggle now.
          *
          * This was a single static "Price" label, with a comment explaining
          * that fomo's version of it "would set a label and change nothing"
          * here — true at the time, because there was no supply figure to
          * multiply by. Jupiter reports `fdv` and `priceUsd` on every token
          * and their ratio is the supply, so the second option now redraws
          * the axis against a real number. See lib/chain/denom.ts.
          *
          * MCap disappears rather than greys out when there is nothing behind
          * the chart. A Binance major has no token and therefore no cap; a
          * disabled control invites a click and then explains itself, and one
          * tab is not a choice — the same rule that removed this control's
          * first version.
          */}
        {/* fomo writes it "Price / MCap", the chosen one in blue. */}
        {canMcap ? (
          <div className="flex items-center px-1.5 font-sans text-[14px] font-medium">
            <button onClick={() => onDenom("price")} aria-pressed={denom === "price"} className={denom === "price" ? "text-action" : "text-champagne hover:text-action"}>
              Price
            </button>
            <span className="px-1 text-mute">/</span>
            <button onClick={() => onDenom("mcap")} aria-pressed={denom === "mcap"} className={denom === "mcap" ? "text-action" : "text-champagne hover:text-action"}>
              MCap
            </button>
          </div>
        ) : (
          <span className="px-1.5 font-sans text-[14px] font-medium text-action">Price</span>
        )}

        {pending && <span className="ml-2 font-mono text-[11px] text-mute">loading…</span>}

        {/* Right side, as on fomo: fullscreen and a snapshot of the chart.
            The clock lives in the chart's bottom bar now. */}
        <div className="ml-auto flex items-center gap-0.5">
          <IconButton label="Fullscreen" onClick={() => sendChartCommand("fullscreen")}>
            <path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" />
          </IconButton>
          <IconButton label="Save a picture of the chart" onClick={() => sendChartCommand("screenshot")}>
            <path d="M3 6.5h3l1.5-2h5l1.5 2h3v9.5H3z" />
            <circle cx="10" cy="11" r="3" />
          </IconButton>
        </div>


        {/* fomo's alert, settings and undo/redo are left out: each stays off
            this row until cipher has something behind it. */}
      </div>
      )}

    </div>
  );
}

/**
 * THE ZONES ON OFFER, in TradingView's own order.
 *
 * Their picker leads with UTC and "Exchange", then walks the world west to
 * east. "Exchange" is dropped: it means the venue's local time, and a Solana
 * AMM has no venue and no floor that opens — offering it would be a control
 * that either does nothing or quietly means UTC.
 *
 * The labels carry the offset because that is what a trader is actually
 * choosing, and the offsets are RENDERED FROM THE ZONE rather than typed in.
 * A hardcoded "(UTC-8) Los Angeles" is wrong for eight months of the year;
 * Intl knows when the clocks change and this does not.
 */
const ZONES = [
  "UTC",
  "Pacific/Honolulu",
  "America/Anchorage",
  "America/Juneau",
  "America/Los_Angeles",
  "America/Phoenix",
  "America/Vancouver",
  "America/Denver",
  "America/Mexico_City",
  "America/El_Salvador",
  "America/Bogota",
  "America/Chicago",
  "America/New_York",
  "America/Toronto",
  "America/Sao_Paulo",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Europe/Zurich",
  "Europe/Athens",
  "Europe/Moscow",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Bangkok",
  "Asia/Shanghai",
  "Asia/Hong_Kong",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Asia/Seoul",
  "Australia/Sydney",
  "Pacific/Auckland",
];

/** The city, without the continent Intl insists on carrying around. */
function cityOf(zone: string): string {
  return zone === "UTC" ? "UTC" : (zone.split("/").pop() ?? zone).replace(/_/g, " ");
}

/**
 * THE ZONE THE AXIS IS DRAWN IN, and the control that changes it.
 *
 * Bold, because it is a control rather than a caption — it was a dim grey
 * label and read as a footnote nobody could act on.
 *
 * Mounted empty and filled in an effect: the server has no timezone to read,
 * so rendering it during SSR would print the deployment's offset and correct
 * itself on hydration — a mismatch React throws the subtree away for, and a
 * wrong claim about the axis in the meantime.
 */
function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-label={label} title={label} className="rounded-md p-1.5 text-champagne transition-colors hover:bg-raised">
      <svg viewBox="0 0 20 20" className="h-[19px] w-[19px]" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden>
        {children}
      </svg>
    </button>
  );
}

/**
 * The chart's clock and the zone its axis is drawn in. Lives in the chart's
 * bottom bar (fomo's place for it); `up` opens the list above the button.
 */
export function TimeZoneBadge({ zone, onZone, up = false }: { zone: string | null; onZone: (z: string) => void; up?: boolean }) {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState<string>("");
  const menu = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLButtonElement>(null);

  /* The clock in the button, so the zone is not an abstract label — you can
     see whether it says what your wall clock says. */
  useEffect(() => {
    if (!zone) return;
    const tick = () =>
      setNow(
        new Intl.DateTimeFormat("en-GB", {
          timeZone: zone === "UTC" ? "UTC" : zone,
          hour12: false,
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }).format(new Date()),
      );
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [zone]);

  /*
   * Click anywhere else to dismiss — measured against the menu's box, not by
   * stopping propagation inside it.
   *
   * THE SCROLLBAR IS WHY. Dragging a native scrollbar does not dispatch a
   * pointerdown to the element it belongs to, so the "was it inside?" test
   * has to be geometric. With a propagation guard the drag closed the menu on
   * contact and the only way down the list was the keyboard. `contains` alone
   * has the same hole; comparing coordinates to the rect does not.
   */
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      const box = menu.current?.getBoundingClientRect();
      const btn = anchor.current?.getBoundingClientRect();
      const inside = (r: DOMRect | undefined) =>
        r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (inside(box) || inside(btn)) return;
      setOpen(false);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);

  if (!zone) return null;
  const mins = offsetMinutes(zone);

  return (
    <div className="relative">
      <button
        ref={anchor}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title="The time zone the chart's axis is drawn in"
        className={`rounded-md px-1.5 py-0.5 font-sans text-[13.5px] tabular-nums transition-colors ${
          open ? "bg-raised text-champagne" : "text-champagne hover:bg-raised"
        }`}
      >
        {now} UTC{offsetLabel(mins)}
      </button>

      {open && (
        <div
          ref={menu}
          role="listbox"
          /*
           * data-wheel-pass: the menu scrolls itself and the page stays put.
           *
           * It was data-wheel-lock, which is the chart's flavour — suppress
           * the event entirely. In the capture phase that ran before the
           * browser could scroll anything, so the list could only be moved by
           * dragging its bar. `pass` returns without preventDefault, leaving
           * the native scroll alone; overscroll-contain below stops the
           * chain once the menu hits an end.
           */
          data-wheel-pass
          className={`absolute z-50 ${up ? "bottom-full right-0 mb-1" : "left-0 top-full mt-1"} max-h-[320px] w-[230px] overflow-y-auto overscroll-contain rounded-lg border border-line bg-panel py-1 shadow-xl shadow-black/50`}
        >
          {ZONES.map((z) => {
            const m = offsetMinutes(z);
            const on = z === zone;
            return (
              <button
                key={z}
                role="option"
                aria-selected={on}
                onClick={() => {
                  onZone(z);
                  setOpen(false);
                }}
                className={`flex w-full items-baseline gap-2 px-3 py-1.5 text-left font-sans text-[13px] transition-colors ${
                  on ? "bg-raised text-champagne" : "text-ash hover:bg-slate hover:text-champagne"
                }`}
              >
                {z !== "UTC" && (
                  <span className="shrink-0 font-mono text-[11.5px] text-mute">
                    (UTC{offsetLabel(m)})
                  </span>
                )}
                <span className="truncate">{cityOf(z)}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
