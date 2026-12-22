"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Interval } from "@/lib/market";
import { INTERVAL_META, INTERVAL_ORDER, type IntervalGroup } from "@/lib/market";
import { STYLES, setStyle, useChartPrefs } from "@/lib/chart/prefs";
import { IndicatorPicker } from "./chart/indicator-picker";

/**
 * The chart's tool row: bar size, bar style, indicators (22 Dec 2026, "i want
 * indicators, different candles option and then time from 1s to all that
 * tradingview gives").
 *
 * Laid out the way TradingView lays it out, because that is where every
 * trader's hand already goes: the common sizes as buttons, every size in a
 * menu beside them, then the style, then indicators. A size picked from the
 * menu joins the row while it is on, so the row always shows what is drawn.
 *
 * Every entry here does something. The style and indicator controls were the
 * "fomo tool cluster" this row once drew as dead buttons; they are back now
 * that there is real arithmetic behind each one (lib/chart/catalog.ts).
 */
export function ChartTools({
  interval,
  onInterval,
}: {
  interval: Interval;
  onInterval: (i: Interval) => void;
}) {
  const prefs = useChartPrefs();
  const style = STYLES.find((s) => s.id === prefs.style) ?? STYLES[0];
  const count = prefs.studies.length;
  const [picking, setPicking] = useState(false);

  /*
   * fomo's row: the bar size as one button, a candle icon for the style,
   * "fx Indicators", each split by a hairline. Sizes and styles open menus.
   */
  return (
    <div className="flex items-center">
      <Menu label="Timeframe" trigger={<span className="font-sans text-[14px] font-medium">{INTERVAL_META[interval].label}</span>} width={232}>
        {(close) => <IntervalGrid interval={interval} onPick={(i) => (onInterval(i), close())} />}
      </Menu>

      <Divider />

      <Menu label={`Chart style: ${style.label}`} trigger={<StyleIcon id={style.id} big />} width={190}>
        {(close) => (
          <ul className="py-1">
            {STYLES.map((s) => (
              <li key={s.id}>
                <button
                  onClick={() => (setStyle(s.id), close())}
                  aria-pressed={s.id === prefs.style}
                  className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left font-sans text-[13px] transition-colors hover:bg-raised ${
                    s.id === prefs.style ? "text-champagne" : "text-ash"
                  }`}
                >
                  <StyleIcon id={s.id} />
                  {s.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Menu>

      <Divider />

      <button
        onClick={() => setPicking(true)}
        className="flex items-center gap-1.5 rounded-md px-2 py-1 font-sans text-[14px] font-medium text-champagne transition-colors hover:bg-raised"
      >
        <span className="font-serif text-[16px] italic leading-none text-ash">ƒ<span className="text-[11px]">x</span></span>
        Indicators
        {count > 0 && <span className="text-[12px] text-mute">{count}</span>}
      </button>
      {picking && <IndicatorPicker onClose={() => setPicking(false)} />}
    </div>
  );
}

export function Divider() {
  return <span className="mx-1.5 h-5 w-px bg-[rgba(203,208,235,0.12)]" aria-hidden />;
}

const GROUPS: IntervalGroup[] = ["Seconds", "Minutes", "Hours", "Days"];

function IntervalGrid({ interval, onPick }: { interval: Interval; onPick: (i: Interval) => void }) {
  return (
    <div className="space-y-2.5 p-3">
      {GROUPS.map((g) => (
        <div key={g}>
          <div className="mb-1 font-sans text-[10px] uppercase tracking-[0.08em] text-mute">{g}</div>
          <div className="grid grid-cols-4 gap-1">
            {INTERVAL_ORDER.filter((i) => INTERVAL_META[i].group === g).map((i) => (
              <button
                key={i}
                onClick={() => onPick(i)}
                aria-pressed={i === interval}
                className={`rounded-md py-1 font-mono text-[11px] transition-colors ${
                  i === interval ? "bg-raised text-champagne" : "bg-slate text-ash hover:text-champagne"
                }`}
              >
                {INTERVAL_META[i].label}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * A button and the panel it opens. Closes on a click outside or Escape, the
 * two ways anyone expects a menu to go away.
 */
function Menu({
  label,
  trigger,
  width,
  boxed = false,
  children,
}: {
  label: string;
  trigger: ReactNode;
  width: number;
  boxed?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        aria-label={label}
        title={label}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`flex items-center rounded-md px-2 py-1 transition-colors ${
          boxed ? "bg-slate" : ""
        } ${open ? "bg-raised text-champagne" : "text-champagne hover:bg-raised"}`}
      >
        {trigger}
      </button>
      {open && (
        <div
          role="menu"
          style={{ width }}
          className="absolute left-0 top-full z-50 mt-1.5 overflow-hidden rounded-xl border border-line bg-panel shadow-2xl"
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function Chevron() {
  return (
    <svg viewBox="0 0 10 10" className="h-2.5 w-2.5" aria-hidden>
      <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

/** A small drawing of each style, so the menu reads at a glance. */
function StyleIcon({ id, big = false }: { id: (typeof STYLES)[number]["id"]; big?: boolean }) {
  const c = "currentColor";
  const box = (d: ReactNode) => (
    <svg viewBox="0 0 16 16" className={`${big ? "h-[18px] w-[18px]" : "h-4 w-4"} shrink-0`} aria-hidden>
      {d}
    </svg>
  );
  switch (id) {
    case "candles":
    case "heikin":
      return box(
        <>
          <path d="M5 2v12M11 3v10" stroke={c} />
          <rect x="3.5" y="5" width="3" height="6" fill={c} />
          <rect x="9.5" y="6" width="3" height="4" fill={c} />
        </>,
      );
    case "hollow":
      return box(
        <>
          <path d="M5 2v3M5 11v3M11 3v3M11 10v3" stroke={c} />
          <rect x="3.5" y="5" width="3" height="6" fill="none" stroke={c} />
          <rect x="9.5" y="6" width="3" height="4" fill={c} />
        </>,
      );
    case "bars":
      return box(<path d="M5 2v12M3 5h2M5 11h2M11 3v10M9 6h2M11 10h2" stroke={c} fill="none" />);
    case "line":
      return box(<path d="M1.5 12 6 7l3 3 5.5-6.5" stroke={c} fill="none" strokeWidth="1.4" />);
    case "area":
      return box(<path d="M1.5 12 6 7l3 3 5.5-6.5V14h-13Z" fill={c} fillOpacity=".35" stroke={c} />);
    case "baseline":
      return box(
        <>
          <path d="M1 8.5h14" stroke={c} strokeDasharray="1.5 1.5" />
          <path d="M1.5 12 6 6l3 4 5.5-7" stroke={c} fill="none" strokeWidth="1.4" />
        </>,
      );
  }
}
