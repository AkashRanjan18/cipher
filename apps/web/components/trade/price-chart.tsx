"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  createChart,
  HistogramSeries,
  ColorType,
  CrosshairMode,
  createSeriesMarkers,
  PriceScaleMode,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type LogicalRange,
  type SeriesMarker,
  type SeriesType,
  type Time,
} from "lightweight-charts";
import { barStart, foldLivePrice, INTERVAL_META, type Candle, type Interval } from "@/lib/market";
import { removeStudy, useChartPrefs, type ChartStyle } from "@/lib/chart/prefs";
import { studyLabel } from "./chart/indicator-picker";
import { onChartCommand, subZeros } from "@/lib/chart/bus";
import { TimeZoneBadge } from "./chart-header";
import type { Interval as Iv } from "@/lib/market";
import { addPriceSeries, StudyLayer, Presenter, type Palette } from "./chart/series";
import { offsetMinutes } from "@/lib/tz";
import { Avatar } from "./avatar";

/**
 * Price chart.
 *
 * lightweight-charts renders to canvas and imperatively owns its DOM node, so
 * it lives behind a ref and is created once in an effect rather than described
 * in JSX. React never re-renders it — data goes in through the series API.
 *
 * There used to be a layer of trader avatars and their "thesis" over the
 * candles. Every one of them was invented — made-up people saying made-up
 * things about a real price series — and that is the worst place on the whole
 * page to put fiction, because it sits ON the one thing that is true. Gone,
 * along with the overlay checkboxes that filtered them.
 *
 * v5 API: chart.addSeries(CandlestickSeries, opts). v4's addCandlestickSeries()
 * no longer exists, and most examples online are still v4.
 */

/*
 * The canvas cannot read CSS variables — lightweight-charts wants literal
 * colours — so the theme is resolved once, here, off the document element.
 *
 * These used to be four hardcoded hexes, and they had drifted: the candles
 * were #4ade80 while --color-up was #22c98a, so the chart's green and every
 * other green on the page were different greens and nobody could say which
 * was the real one. Reading the tokens means the palette has one home.
 */
function token(name: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name);
  return v.trim() || fallback;
}

/**
 * Volume bars, washed back so they do not fight the candles.
 *
 * ALPHA rather than the pre-flattened solids (#146737 / #83331F): over the
 * chart ground the maths is identical, but alpha also composites correctly
 * over the grid lines crossing behind the bars, where a solid would paint
 * straight over them. It also survives a change of ground colour, which a hex
 * baked against one background does not.
 */
function wash(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** 0.5, per spec. Was 0.3, which left volume nearly invisible on a dark ground. */
const VOLUME_ALPHA = 0.5;

/**
 * How many decimals this series needs.
 *
 * A memecoin at 3e-6 needs nine or every candle collapses onto one flat line;
 * the same token viewed as a $278M market cap needs none, and nine would
 * render "278,840,192.000000000". The axis has to follow the magnitude.
 */
/**
 * THE AXIS SPEAKS THE READER'S CLOCK, NOT UTC.
 *
 * lightweight-charts has no timezone setting: it treats a UNIX timestamp as
 * UTC and draws day boundaries there. In Asia/Calcutta, UTC+5:30, that put
 * the newest bar of 17 Sep 18:00 UTC on an axis whose right edge read "17"
 * while the wall clock had been 18 Sep for half an hour — a chart that looks
 * a day stale when it is 56 minutes old.
 *
 * The library's own answer, and the only one that gets the day RULES right as
 * well as the labels, is to shift the timestamps into local wall-clock
 * seconds before handing them over. A tickMarkFormatter would relabel the
 * ticks and still place the date break at UTC midnight, which is worse than
 * being consistently in UTC.
 *
 * NOTHING ELSE SEES THE SHIFT. It is applied where bars enter the chart and
 * nowhere else — the fetched candles, the ledger, the trigger engine and
 * every timestamp that is compared to a real clock stay in true epoch. The
 * one thing that has to follow is the live fold, which decides whether a tick
 * belongs to the forming bar or opens the next one; it is given a shifted
 * `now` so both sides of that comparison are in the same frame.
 *
 * The zone is CHOSEN, not read: the picker in the chart header owns it, so
 * the axis can be put in any market's clock rather than only the reader's.
 */
function tzOffsetSeconds(zone: string | null): number {
  return zone ? offsetMinutes(zone) * 60 : 0;
}

/** Bars moved into local wall-clock time, for the axis only. */
function toLocal(candles: Candle[], offset: number): Candle[] {
  if (offset === 0) return candles;
  return candles.map((c) => ({ ...c, time: c.time + offset }));
}

function precisionFor(candles: Candle[]): number {
  const last = candles[candles.length - 1]?.close ?? 0;
  if (last >= 1000) return 2;
  if (last >= 1) return 4;
  return 9;
}

/**
 * Pixels per candle when the chart opens, and when it is reset.
 *
 * The chart used to call fitContent() on every load, which frames ALL the
 * data — a thousand bars into about 930 pixels, or 0.93px per candle. At that
 * width a candle has no body, no wick and no colour you can read; the chart
 * became a texture. Nobody trades off a texture.
 *
 * Nine pixels is the width at which a body, both wicks and the direction are
 * all legible, and it is roughly where TradingView's own default sits. It is
 * a SPACING rather than a bar count on purpose: fixing the count would make
 * candles fat on a wide monitor and thin on a laptop, and the whole point is
 * that they are always readable.
 */
const DEFAULT_BAR_SPACING = 9;

/**
 * Empty bars kept to the right of the newest one.
 *
 * Without it the forming candle is welded to the price axis, and the live
 * price label — which sits in the axis — covers the bar it is labelling.
 */
const RIGHT_OFFSET = 12;

/*
 * On a phone, 12 empty bars is a third of the plot: 108px of nothing beside
 * a 390px screen's price axis. Four still keeps the live label off the
 * forming candle, which is the only job the gap has.
 */
const rightOffsetFor = (width: number) => (width < 640 ? 4 : RIGHT_OFFSET);

const volumeColor = (c: Candle, up: string, down: string) =>
  c.close >= c.open ? wash(up, VOLUME_ALPHA) : wash(down, VOLUME_ALPHA);

/**
 * Strictly ascending by time, keeping the LAST of any duplicate.
 *
 * Last rather than first because the repeated bucket is the one still being
 * filled, and its final copy carries the current close. Returns the input
 * untouched when it is already clean, which is almost always.
 */
function ascending(candles: Candle[]): Candle[] {
  let ok = true;
  for (let i = 1; i < candles.length; i++) {
    if (candles[i].time <= candles[i - 1].time) {
      ok = false;
      break;
    }
  }
  if (ok) return candles;

  const byTime = new Map<number, Candle>();
  for (const c of candles) {
    if (Number.isFinite(c.time)) byTime.set(c.time, c);
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/**
 * The OHLC readout, and the change on the bar being read.
 *
 * Every terminal prints this because reading a candle's exact values by eye is
 * guesswork. The CHANGE is the part cipher was missing: open and close on
 * their own make you do the subtraction, and the number people actually want
 * from a bar is how far it moved and by what percent.
 *
 * DECIMALS COME FROM THE SERIES, not from a fixed format. `toPrecision(4)`
 * rendered SOL's $103.19 as "103.2" — dropping a cent from the number someone
 * is deciding on — while a memecoin at $0.0000027 needs nine places to say
 * anything at all. The same precision the price axis uses keeps the legend and
 * the scale agreeing.
 */
function Legend({
  bar,
  name,
  interval,
  candles,
  showVolume,
  open,
  onToggle,
  children,
}: {
  bar: Candle;
  name: string;
  interval: string;
  candles: Candle[];
  showVolume: boolean;
  open: boolean;
  onToggle: () => void;
  children?: React.ReactNode;
}) {
  /*
   * DECIMALS SCALE WITH THE PRICE, and this is the legend's own rule rather
   * than the axis's.
   *
   * `precisionFor` gives four places to anything over a dollar, which renders
   * SOL as "97.1406" — four digits of noise on a number nobody quotes past the
   * cent. Two is what every terminal shows for a dollar-priced asset. But two
   * would render a memecoin at $0.0000027 as "0.00", so the rule has to bend
   * with the magnitude: five significant figures, wherever the decimal point
   * happens to be.
   *
   * BUCKETS DID NOT DELIVER THAT. Thresholds at 0.01 and 0.0001 give a fixed
   * number of places across a hundredfold span, so what you actually got was
   * three to five significant figures depending on where inside a bucket the
   * price sat. PUMP at 0.003495 landed on six places — "0.003495", four
   * figures — against fomo's "0.0035374". Reading one digit short on a coin
   * quoted in ten-thousandths is the difference between two prices.
   *
   * Taking it from the exponent makes it exactly five, everywhere.
   */
  const places = (v: number) => {
    if (v >= 1) return 2;
    /* 0.0035 → exponent -3 → 7 places → 0.0035374. Clamped because a token
       priced at 1e-12 would otherwise ask for a number wider than the panel,
       and because log10(0) is -Infinity. */
    return Math.min(12, Math.max(4, 4 - Math.floor(Math.log10(v))));
  };
  const scale = places(Math.abs(bar.close) || 1);
  /*
   * ABBREVIATED PAST A MILLION, for the same reason the axis is.
   *
   * The two-decimal branch below was written when the series was always a
   * price, where "1,430.72" is exactly right. Switching the chart to market
   * cap made every bar nine digits wide and the legend printed
   * "O64,024,394,253.86 H64,024,394,253.86 L63,607,593,626.38" — four numbers
   * that fill the panel and that nobody can tell apart at a glance, which is
   * the only way a legend is ever read.
   *
   * The thresholds match the axis formatter's deliberately: a legend that
   * says 63.61B under an axis tick reading 63.61B is one reading, and the
   * same number written two ways is two.
   */
  const fmt = (v: number) => {
    const a = Math.abs(v);
    if (a >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(2)}B`;
    if (a >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
    if (a >= 1000)
      return v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return subZeros(v.toFixed(scale));
  };
  /* Dollars, as fomo prints them: "$37.2K", "$-16K", "$0.0₅1907". */
  const dollars = (v: number) => `$${fmt(v)}`;
  const vol = (v: number) =>
    v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(2)}K` : v.toFixed(2);

  /* Against the bar's OWN open — this describes one candle, not the day. */
  const delta = bar.close - bar.open;
  const pct = bar.open > 0 ? (delta / bar.open) * 100 : 0;
  const up = delta >= 0;
  const tone = up ? "text-up" : "text-down";
  const sign = up ? "+" : "";

  /*
   * fomo's legend: no box, the name line in white, O/H/L/C labels in white
   * with the values in the bar's colour, then a Volume line, then a small
   * button that folds everything under the name line away.
   */
  return (
    <div className="pointer-events-none absolute left-3 top-2 z-10 flex flex-col items-start gap-1 font-sans text-[13px] tabular-nums [text-shadow:0_1px_2px_rgba(0,0,0,0.8)]">
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
        <span className="font-medium text-champagne">
          {name} · {interval} · cipher
        </span>
        {(
          [
            ["O", bar.open],
            ["H", bar.high],
            ["L", bar.low],
            ["C", bar.close],
          ] as const
        ).map(([k, v]) => (
          <span key={k} className="text-champagne">
            {k}
            <span className={tone}>{dollars(v)}</span>
          </span>
        ))}
        <span className={tone}>
          ${sign}
          {Math.abs(delta) >= 1000 ? `${(delta / (Math.abs(delta) >= 1e6 ? 1e6 : 1e3)).toFixed(1)}${Math.abs(delta) >= 1e6 ? "M" : "K"}` : fmt(delta)} ({sign}
          {pct.toFixed(2)}%)
        </span>
      </div>
      {open && showVolume && (
        <div className="text-champagne">
          Volume <span className={tone}>{vol(bar.volume)}</span>
        </div>
      )}
      {open && children}
      <button
        onClick={onToggle}
        aria-label={open ? "Hide legend rows" : "Show legend rows"}
        className="pointer-events-auto mt-0.5 grid h-6 w-8 place-items-center rounded-md border border-[rgba(203,208,235,0.16)] text-champagne hover:bg-raised"
      >
        <svg viewBox="0 0 10 10" className={`h-2.5 w-2.5 transition-transform ${open ? "" : "rotate-180"}`} aria-hidden>
          <path d="M2 6.5 5 3.5 8 6.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      </button>
    </div>
  );
}

/**
 * A cipher trader's fill, to be marked on the bar it happened in (21 Dec
 * 2026, "trader moves"). Real fills from the coin feed only — never invented.
 */
export interface ChartMark {
  /** Unix seconds. */
  ts: number;
  side: "buy" | "sell";
  handle: string;
}

/** A post on this coin, drawn as its author's face on the bar it was written in. */
export interface ChartFace {
  id: string;
  /** Unix seconds. */
  ts: number;
  handle: string;
  body: string;
}

export function PriceChart({
  candles,
  marks,
  faces,
  livePrice,
  barSeconds,
  name,
  interval,
  seriesKey,
  pending = false,
  resetSignal = 0,
  zone,
  onNeedOlder,
  onInterval,
  onZone,
}: {
  candles: Candle[];
  /**
   * The series for THIS market has not arrived yet.
   *
   * Only changes what an empty chart says. "No price history for this pool"
   * is a statement about the token and it was being shown while the token's
   * history was still in flight, which is a different thing and reads as a
   * dead market.
   */
  pending?: boolean;
  /**
   * WHAT THE SERIES *IS* — the market, the bar size and the denomination.
   *
   * Without it the chart could not tell "a different token" from "the same
   * token, one bar later", so it did the safe thing for both: replace every
   * bar and reframe the view. That is right once and intolerable on a poll —
   * it would throw away the zoom and the scroll position every twenty
   * seconds, which is worse than the stale chart it was meant to cure.
   *
   * Same key means the series only grew, and growth is applied with update()
   * — one bar touched, the view untouched.
   */
  seriesKey: string;
  /** What the series is OF. "Solana", "Bonk" — the token, not the ticker. */
  name: string;
  /** Which bar size: the legend's label, and where each bar starts. */
  interval: Interval;
  /** Latest traded price, from the shared poll. Folds into the forming bar. */
  livePrice?: number;
  /** Seconds per bar, so "now" can be placed in the right bucket. */
  barSeconds: number;
  /** IANA zone the time axis is drawn in. Null means UTC. */
  zone?: string | null;
  /**
   * Bump to reframe the chart. Alt+R does it from the keyboard; this is the
   * same reset reachable from outside — "reset the chart" is a sentence
   * people say, and the chart's own state was unreachable from the terminal.
   */
  resetSignal?: number;
  /**
   * The view has reached the oldest bar in hand: fetch the page before this
   * time (unix seconds, true epoch). New bars arrive through `candles`, with
   * the older ones in front; the chart keeps the view where it is.
   */
  onNeedOlder?: (oldest: number) => void;
  /** Cipher traders' fills in this coin, drawn as arrows on their bars. */
  marks?: ChartMark[];
  /** Posts on this coin: the author's face above the bar it was written in. */
  faces?: ChartFace[];
  /** The range buttons pick a bar size to go with the span, as on fomo. */
  onInterval?: (i: Iv) => void;
  /** The clock in the bottom bar sets the axis's time zone. */
  onZone?: (z: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const priceSeries = useRef<ISeriesApi<SeriesType> | null>(null);

  /*
   * HOW IT IS DRAWN (22 Dec 2026): the bar style and the indicators, from the
   * toolbar in the chart header via lib/chart/prefs. Refs mirror them because
   * the effects below run on data, not on these, and must read the current
   * choice when they do.
   */
  const prefs = useChartPrefs();
  const style = useRef<ChartStyle>(prefs.style);
  const builtStyle = useRef<ChartStyle>(prefs.style);
  const present = useRef(new Presenter(prefs.style));
  const studies = useRef(prefs.studies);
  const volumeOn = useRef(prefs.volume);
  const layer = useRef<StudyLayer | null>(null);
  /** The raw bars as drawn (shifted time, forming bar included): what indicators are computed from. */
  const drawnBars = useRef<Candle[]>([]);
  /** Raw bar by drawn time, so the legend reads OHLC whatever the style draws. */
  const rawAt = useRef(new Map<number, Candle>());
  /** A style switch rebuilds the series; this puts the view back where it was. */
  const keepRange = useRef<LogicalRange | null>(null);
  const barSecondsRef = useRef(barSeconds);
  barSecondsRef.current = barSeconds;
  const volumeSeries = useRef<ISeriesApi<"Histogram"> | null>(null);
  const marksApi = useRef<ISeriesMarkersPluginApi<Time> | null>(null);

  /*
   * The bar currently forming. Held in a ref, not state, because it changes on
   * every tick and is pushed into the canvas directly — putting it in state
   * would re-render React for a pixel change the canvas already made.
   */
  const forming = useRef<Candle | null>(null);

  /** The identity and the right edge of what is currently drawn. */
  /**
   * Decimal places on the price axis, taken from the span of the data.
   *
   * A ref because the formatter is handed to createChart once and then called
   * by the library on every repaint — it reads this at the moment it draws,
   * so the LOAD effect can change it without rebuilding the chart.
   */
  const axisPlaces = useRef(2);

  const drawnSeries = useRef("");
  const drawnThrough = useRef(0);
  /** The oldest bar drawn, in the chart's (shifted) time: prepends are detected against it. */
  const drawnFrom = useRef(0);

  /* Read by the range listener, which is attached once at CREATE. */
  const needOlder = useRef(onNeedOlder);
  const oldestInHand = useRef(0);
  useEffect(() => {
    needOlder.current = onNeedOlder;
    oldestInHand.current = candles[0]?.time ?? 0;
  }, [onNeedOlder, candles]);

  /** Whatever the crosshair is over, or the last bar when it is off the chart. */
  const [legend, setLegend] = useState<Candle | null>(null);

  /**
   * Back to the default view: readable candles, newest bar at the right.
   *
   * TradingView binds this to Alt+R and every chart user has it in their
   * fingers, so it is bound to the same keys here. It is one function rather
   * than two code paths because "how the chart opens" and "what reset gives
   * you" must be the same thing — the moment they differ, reset stops being a
   * way back to somewhere familiar.
   */
  const resetView = useCallback(() => {
    const ts = chart.current?.timeScale();
    if (!ts) return;
    ts.applyOptions({
      barSpacing: DEFAULT_BAR_SPACING,
      rightOffset: rightOffsetFor(box.current?.clientWidth ?? 1024),
    });
    ts.scrollToRealTime();
  }, []);

  /* Frame the last `seconds` of the series, newest bar at the right. */
  const frameSpan = useCallback((seconds: number) => {
    const bars = drawnBars.current;
    const ts = chart.current?.timeScale();
    if (!ts || bars.length === 0) return;
    /* By bar count, not by time: a time range is clamped to the bars in
       hand and left the newest bar mid-screen. Bars short of the span are
       asked for by the left-edge loader as the view reaches them. */
    const last = bars.length - 1;
    const count = Math.ceil(seconds / Math.max(1, barSecondsRef.current));
    ts.setVisibleLogicalRange({ from: last - count, to: last + rightOffsetFor(box.current?.clientWidth ?? 1024) });
  }, []);

  /*
   * Bumped every time a chart instance is built, and listed in the LOAD
   * effect's dependencies.
   *
   * Without it the two effects can desynchronise: React runs effects twice in
   * development, so CREATE builds a chart, the cleanup destroys it, and CREATE
   * builds a second one — but LOAD does not re-run, because `candles` never
   * changed. setData then landed on the destroyed instance and the visible
   * chart stayed empty. Anything that remounts this component in production
   * hits the same path.
   */
  const [generation, setGeneration] = useState(0);

  /* fomo's bottom bar: a span to show, and how the price axis is scaled. */
  const [legendOpen, setLegendOpen] = useState(true);
  const [scaleMode, setScaleMode] = useState<"normal" | "percent" | "log">("normal");
  const [autoScale, setAutoScale] = useState(true);
  /** Seconds of history to frame once the bars for the chosen span arrive. */
  const pendingSpan = useRef<number | null>(null);
  const root = useRef<HTMLDivElement>(null);

  /*
   * The axis is a few characters wide. A market cap printed in full is
   * "310000000.00" — technically correct and unreadable at a glance,
   * which is the only way an axis is ever read.
   */
  /*
   * DECIMALS COME FROM THE SPAN, NOT THE PRICE, and the difference is
   * the whole axis on a stablecoin.
   *
   * The rule was magnitude-based — two places at or above a dollar,
   * three significant figures below — which is right for SOL and prints
   * USDC's thirteen gridlines as eight ticks reading 1.00 and five
   * reading 0.999. Every level on the chart had the same label, so the
   * axis said nothing at all.
   *
   * What separates two ticks is the distance between them. A series
   * spanning nine dollars needs cents; one spanning a thousandth of a
   * cent needs five more places, whatever the number in front.
   */
  /*
   * The price axis's labels, ON THE PRICE SERIES rather than chart-wide. A
   * chart-wide formatter also wrote the RSI and MACD axes, printing RSI as
   * "70.000000000"; those panes now carry their own (chart/series.ts).
   */
  const axisFormat = useCallback((p: number): string => {
    // The bottom margin is room for the volume bars, and the scale
    // labels it as if price ran on below zero. No price is negative.
    if (p < 0) return "";
    /* In dollars, as fomo's axis reads: "$21.2K", "$0.0₅1907". */
    if (p >= 1_000_000_000) return `$${(p / 1_000_000_000).toFixed(2)}B`;
    if (p >= 1_000_000) return `$${(p / 1_000_000).toFixed(1)}M`;
    if (p >= 1_000) return `$${(p / 1_000).toFixed(1)}K`;
    // The places come from the span of the whole series, which history
    // stretches: a coin that fell from 0.003 to 0.000002 drew its own
    // price as 0.00000. Every label keeps four significant digits too.
    const own = p > 0 ? 3 - Math.floor(Math.log10(p)) : 0;
    return `$${subZeros(p.toFixed(Math.min(12, Math.max(axisPlaces.current, own))))}`;
  }, []);

  const palette = useCallback(
    (): Palette => ({
      up: token("--color-up", "#21c95e"),
      down: token("--color-down", "#ff622e"),
      line: token("--color-action", "#516af6"),
    }),
    [],
  );

  /* Indicators over what is drawn. `full` after a load; a tick moves the last point. */
  const paintIndicators = useCallback(
    (full: boolean) => {
      const l = layer.current;
      if (!l) return;
      /* Bars are already in the chart's clock, so a plain day is the local day. */
      l.paint(drawnBars.current, studies.current, { barSeconds: barSecondsRef.current, dayOf: (t) => Math.floor(t / 86_400) }, full);
      const vol = volumeSeries.current;
      const showVol = volumeOn.current;
      vol?.applyOptions({ visible: showVol });
      chart.current?.priceScale("right").applyOptions({
        scaleMargins: { top: 0.15, bottom: showVol ? 0.35 : 0.12 },
      });
    },
    [palette],
  );

  /* Every bar into the price series, in the current style. */
  const drawAll = useCallback((bars: Candle[]) => {
    const price = priceSeries.current;
    if (!price) return;
    rawAt.current = new Map(bars.map((b) => [b.time, b]));
    drawnBars.current = bars.slice();
    if (style.current === "baseline" && bars.length) {
      price.applyOptions({ baseValue: { type: "price", price: bars[0].close } } as never);
    }
    price.setData(present.current.all(bars) as never);
  }, []);

  /* One bar, the forming one or a new one after it. */
  const drawOne = useCallback((b: Candle) => {
    const price = priceSeries.current;
    if (!price) return;
    rawAt.current.set(b.time, b);
    const bars = drawnBars.current;
    const last = bars[bars.length - 1];
    if (last && last.time === b.time) bars[bars.length - 1] = b;
    else if (!last || b.time > last.time) bars.push(b);
    price.update(present.current.one(b) as never);
  }, []);

  /*
   * CREATE. Empty deps: the chart is built once and outlives every data
   * change. Rebuilding it per update — which is what listing `candles` here
   * would do — throws away zoom and pan on every poll, and on a live chart
   * that makes the whole pane unusable.
   */
  useEffect(() => {
    if (!box.current) return;

    const INK = token("--color-ink", "#060510");
    const UP = token("--color-up", "#21c95e");
    const GRID = "#1d1c26";
    const DOWN = token("--color-down", "#ff622e");
    // The grid and the axis borders are the same translucent lavender the
    // panels use, so the chart is bounded like every other surface.
    const LINE = token("--color-line", "#23212f");

    const c = createChart(box.current, {
      layout: {
        // The canvas paints its own background; without this it is white.
        /* fomo's chart, measured off their page (22 Dec 2026): the canvas is
           the page colour, the axis text near-white and larger, sans. */
        background: { type: ColorType.Solid, color: token("--color-panel", INK) },
        textColor: "#e6e6ee",
        fontSize: 12,
        fontFamily: "var(--font-sans), system-ui, sans-serif",
        /* The line between the price and the RSI/MACD panes: the panels' own
           hairline, not the library's default navy. */
        panes: { separatorColor: LINE, separatorHoverColor: "rgba(203,208,235,0.18)" },
      },
      /* The square grid, back on request (22 Dec 2026), drawn over the
         page colour. */
      grid: {
        vertLines: { color: GRID },
        horzLines: { color: GRID },
      },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: LINE },
      timeScale: {
        borderColor: LINE,
        timeVisible: true,
        barSpacing: DEFAULT_BAR_SPACING,
        rightOffset: rightOffsetFor(box.current.clientWidth),
      },
      autoSize: true,
    });

    const price = addPriceSeries(c, style.current, { up: UP, down: DOWN, line: token("--color-action", "#516af6") });
    // Replaced on every load — see the LOAD effect.
    price.applyOptions({ priceFormat: { type: "custom", minMove: 0.000000001, formatter: axisFormat, tickmarksFormatter: (ps: number[]) => ps.map(axisFormat) } });
    builtStyle.current = style.current;
    present.current = new Presenter(style.current);

    const volume = c.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      // Its own scale, so volume does not squash the price series.
      priceScaleId: "volume",
      // Its last value was drawn as a label on the PRICE axis ("1.1M" over
      // 54.00), where it reads as a price. Volume is in the legend instead.
      lastValueVisible: false,
      priceLineVisible: false,
    });
    /*
     * HOW MUCH OF THE PANE THE PRICES OCCUPY, which is what decides how long a
     * wick looks.
     *
     * Left at the library default — top 0.2, bottom 0.1 — the series filled
     * 70% of the height. The same candles on fomo fill about 50%, which is why
     * cipher's wicks read as roughly 1.7x longer for data that is, measured
     * against Binance, only about a third wider. Nearly all of the difference
     * was magnification, not the feed.
     *
     * A wick is the same number of DOLLARS either way. Giving the range half
     * the pane instead of seven tenths makes it the number of PIXELS a trader
     * expects, and leaves the headroom that stops a spike touching the frame.
     *
     * The bottom margin also clears the volume strip. Price previously ran to
     * 90% while volume started at 80%, so the histogram was drawn through the
     * bottom of the candles — which on a thin bar is indistinguishable from a
     * long lower wick, and made the problem look worse than it was.
     */
    c.priceScale("right").applyOptions({
      scaleMargins: { top: 0.15, bottom: 0.35 },
    });

    c.priceScale("volume").applyOptions({
      // Its own strip at the very bottom, below where price now stops.
      scaleMargins: { top: 0.85, bottom: 0 },
    });

    /*
     * The OHLC legend. Reading exact values off a candle by eye is guesswork,
     * so every terminal prints the hovered bar. Leaving the chart falls back
     * to the newest bar rather than blanking — an empty legend reads as a
     * broken panel.
     */
    c.subscribeCrosshairMove((param) => {
      /* The RAW bar, whatever the style draws: a line has no OHLC, and a
         Heikin Ashi bar's values are averages nobody trades at. */
      const bar = param.time === undefined ? undefined : rawAt.current.get(Number(param.time));
      if (!bar) {
        setLegend(forming.current);
        return;
      }
      setLegend(bar);
    });

    /*
     * THE LEFT EDGE ASKS FOR MORE. Within 40 bars of the oldest bar in hand,
     * the page before it is requested; it lands through `candles` and LOAD
     * prepends it. The terminal holds one request in flight and stops at the
     * launch, so this can fire on every pixel of a drag without cost.
     */
    c.timeScale().subscribeVisibleLogicalRangeChange((r) => {
      if (!r || r.from > 40) return;
      const oldest = oldestInHand.current;
      if (oldest > 0) needOlder.current?.(oldest);
    });

    chart.current = c;
    priceSeries.current = price;
    volumeSeries.current = volume;
    marksApi.current = createSeriesMarkers(price, []);
    layer.current = new StudyLayer(c);
    /* A new canvas holds nothing, so the next load must be a full one however
       familiar the series looks. */
    drawnSeries.current = "";
    drawnThrough.current = 0;
    // Tells LOAD there is a new, empty chart waiting for data.
    setGeneration((n) => n + 1);

    // Without this the canvas leaks on every navigation.
    return () => {
      c.remove();
      chart.current = null;
      priceSeries.current = null;
      volumeSeries.current = null;
      marksApi.current = null;
      layer.current?.forget();
      layer.current = null;
    };
  }, []);

  /*
   * A NEW STYLE IS A NEW SERIES. A candlestick series cannot become a line,
   * so the price series is swapped and the next load redraws everything into
   * it — with the view kept, since only the drawing changed.
   */
  useEffect(() => {
    style.current = prefs.style;
    const c = chart.current;
    const old = priceSeries.current;
    if (!c || !old || builtStyle.current === prefs.style) return;
    keepRange.current = c.timeScale().getVisibleLogicalRange();
    const format = old.options().priceFormat;
    marksApi.current?.detach();
    c.removeSeries(old);
    const next = addPriceSeries(c, prefs.style, palette());
    next.applyOptions({ priceFormat: format });
    priceSeries.current = next;
    marksApi.current = createSeriesMarkers(next, []);
    builtStyle.current = prefs.style;
    present.current = new Presenter(prefs.style);
    drawnSeries.current = "";
    drawnThrough.current = 0;
    setGeneration((n) => n + 1);
  }, [prefs.style, palette]);

  /* Indicators added, removed or re-set: redraw them over what is already drawn. */
  useEffect(() => {
    studies.current = prefs.studies;
    volumeOn.current = prefs.volume;
    paintIndicators(true);
  }, [prefs.studies, prefs.volume, paintIndicators]);

  /*
   * LOAD, AND THE TWO THINGS IT HAS TO TELL APART.
   *
   * A DIFFERENT SERIES — another token, another bar size, price against market
   * cap — replaces every bar and reframes the view. THE SAME SERIES, LONGER —
   * which is what a refetch brings back twenty seconds later — must leave the
   * view exactly where the user put it and only touch the bars that changed.
   *
   * It used to do the first for both, because `candles` arriving was the only
   * signal it had. That was survivable while the series was fetched once; the
   * moment it is polled, reframing on every response means the chart snatches
   * itself back from your zoom four times a minute.
   *
   * update() is the library's own answer: it rewrites one bar and leaves the
   * time scale, the crosshair and the scroll position alone.
   */
  useEffect(() => {
    const price = priceSeries.current;
    const volume = volumeSeries.current;
    if (!price || !volume || candles.length === 0) return;

    /*
     * THE LIBRARY ASSERTS RATHER THAN COPES, so the invariant is enforced here
     * as well as at every feed.
     *
     *   Assertion failed: data must be asc ordered by time,
     *   index=299, time=1789290840, prev time=1789290840
     *
     * That is a full-screen runtime error over the entire terminal — the
     * chart, the ticket, the balance, all of it — thrown because one upstream
     * repeated a bucket. GeckoTerminal does exactly that with the bucket still
     * forming, and it was fixed there too, but a data feed is a thing that
     * will surprise you again and the app taking itself down is never the
     * right response to a duplicate row.
     *
     * Cheap: already-ascending data is the common case and this is one pass
     * that copies nothing when it holds.
     */
    const clean = ascending(candles);

    /*
     * NOTHING TO DRAW MEANS DRAW NOTHING. Returning early here left the
     * previous market's bars on the canvas under the new token's header,
     * which is the bug this whole pass is about — the series has to be
     * emptied, not merely left alone.
     */
    if (clean.length === 0) {
      price.setData([]);
      volume.setData([]);
      drawnBars.current = [];
      rawAt.current = new Map();
      paintIndicators(true);
      drawnSeries.current = "";
      drawnThrough.current = 0;
      drawnFrom.current = 0;
      forming.current = null;
      setLegend(null);
      return;
    }

    /*
     * Reapply the format before the data. Switching Price -> MCap moves the
     * series by eight orders of magnitude, and the axis built for one is
     * unreadable for the other.
     */
    const p = precisionFor(clean);
    price.applyOptions({
      /* The ticks too: left to the library they dropped the "$". */
      priceFormat: { type: "custom", minMove: 10 ** -p, formatter: axisFormat, tickmarksFormatter: (ps: number[]) => ps.map(axisFormat) },
    });

    /* How far apart the ticks will be, which is what decides how many places
       it takes to tell them apart. Clamped: a token at 1e-12 would otherwise
       ask for an axis wider than the pane. */
    let lo = Infinity;
    let hi = -Infinity;
    for (const d of clean) {
      if (d.low < lo) lo = d.low;
      if (d.high > hi) hi = d.high;
    }
    const span = hi - lo;
    axisPlaces.current =
      span > 0 ? Math.min(12, Math.max(2, 2 - Math.floor(Math.log10(span)))) : 2;

    const shown = toLocal(clean, tzOffsetSeconds(zone ?? null));
    const up = token("--color-up", "#21c95e");
    const down = token("--color-down", "#ff622e");
    const bar = (d: Candle) => ({ time: d.time, value: d.volume, color: volumeColor(d, up, down) });

    /* The ZONE belongs in the identity: changing it moves every timestamp, so
       the bars on screen are no longer the bars in hand. */
    const identity = `${seriesKey}|${zone ?? ""}`;

    if (drawnSeries.current === identity && drawnThrough.current > 0 && shown[0].time < drawnFrom.current) {
      /*
       * THE SAME SERIES, WITH OLDER HISTORY IN FRONT. update() cannot add a
       * bar before the oldest one, so this is a setData, and the view is put
       * back to the exact time range it showed: the user dragged left and
       * should see the new bars appear beside them, not be thrown back to now.
       */
      const ts = chart.current?.timeScale();
      const view = ts?.getVisibleRange();
      drawAll(shown);
      volume.setData(shown.map(bar) as never);
      if (ts && view) ts.setVisibleRange(view);
      drawnFrom.current = shown[0].time;
      const newest = shown[shown.length - 1];
      /* setData dropped a bar the live price had opened past the server's
         newest; put it back so the tick keeps extending the right bar. */
      if (forming.current && forming.current.time > newest.time) {
        drawOne(forming.current);
        volume.update(bar(forming.current) as never);
        drawnThrough.current = forming.current.time;
      } else {
        drawnThrough.current = newest.time;
        forming.current = newest;
      }
    } else if (drawnSeries.current === identity && drawnThrough.current > 0) {
      /*
       * THE SAME SERIES, EXTENDED. Only bars at or after the right edge can
       * have changed — the forming one, and any that opened since.
       *
       * THE FLOOR IS NOT NEGOTIABLE, and ignoring it took the whole terminal
       * down. update() throws "Cannot update oldest data" for any time before
       * the series' newest, and a throw inside a passive effect is not a
       * dropped frame: React unwinds the commit and every effect below it is
       * lost, so the candle poll and the shared price poll both stop. The
       * chart freezes, and the page behind it is dead rather than slow.
       *
       * It fires on a clock boundary, not on a rare race. The TICK effect
       * below opens the next bar the moment the bucket rolls over — seconds
       * before the server has a candle for it — so the drawn series is
       * routinely one bar AHEAD of the newest bar the poll returns.
       */
      let floor = drawnThrough.current;
      for (const d of shown) {
        if (d.time < floor) continue;
        drawOne(d);
        volume.update(bar(d) as never);
        floor = d.time;
      }
      drawnThrough.current = floor;

      /*
       * The forming bar may not step backwards either, for the same reason:
       * the tick folds live prices into whatever this points at and pushes
       * the result, so aiming it at an older server bar re-opens the fault
       * one tick later instead of now.
       */
      const newest = shown[shown.length - 1];
      if (newest && (!forming.current || newest.time >= forming.current.time)) {
        forming.current = newest;
        setLegend(newest);
      }
    } else {
      drawAll(shown);
      volume.setData(shown.map(bar) as never);
      /* Not fitContent(). See DEFAULT_BAR_SPACING — framing a thousand bars is
         what made every candle a hairline. A style switch is the exception:
         same data, same place, only drawn differently. */
      if (keepRange.current) {
        chart.current?.timeScale().setVisibleLogicalRange(keepRange.current);
        keepRange.current = null;
      } else if (pendingSpan.current) {
        frameSpan(pendingSpan.current);
        pendingSpan.current = null;
      } else {
        resetView();
      }
      drawnSeries.current = identity;
      drawnThrough.current = shown[shown.length - 1]?.time ?? 0;
      drawnFrom.current = shown[0]?.time ?? 0;

      /* The newest bar becomes the one live prices extend — the SHIFTED one,
         so update() lands on the bar setData actually drew. Stepping back is
         safe here and only here: setData replaced the series, so nothing
         newer survives to be contradicted. */
      forming.current = shown[shown.length - 1] ?? null;
      setLegend(forming.current);
    }
    paintIndicators(true);
  }, [candles, generation, resetView, zone, seriesKey, drawAll, drawOne, paintIndicators, frameSpan]);

  /* 1D, 1W, 1M, 3M, 1Y: the span, with a bar size that draws it in a few
     hundred bars — fomo's buttons, TradingView's pairing. */
  const pickSpan = useCallback(
    (seconds: number, iv: Iv) => {
      if (iv === interval) {
        frameSpan(seconds);
        return;
      }
      pendingSpan.current = seconds;
      onInterval?.(iv);
    },
    [interval, onInterval, frameSpan],
  );

  /* % · log · auto, on the price axis. */
  useEffect(() => {
    chart.current?.priceScale("right").applyOptions({
      mode: scaleMode === "percent" ? PriceScaleMode.Percentage : scaleMode === "log" ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
      autoScale,
    });
  }, [scaleMode, autoScale, generation]);

  /* Fullscreen and the snapshot, asked for by the header's buttons. */
  useEffect(
    () =>
      onChartCommand((cmd) => {
        if (cmd === "fullscreen") {
          const el = root.current;
          if (!el) return;
          if (document.fullscreenElement) void document.exitFullscreen();
          else void el.requestFullscreen?.();
          return;
        }
        const c = chart.current;
        if (!c) return;
        c.takeScreenshot().toBlob((blob) => {
          if (!blob) return;
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = `cipher-${name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${interval}.png`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        });
      }),
    [name, interval],
  );

  /* The same reset, asked for from outside. Skips the first run so mounting
     does not count as a request. */
  const firstReset = useRef(true);
  useEffect(() => {
    if (firstReset.current) {
      firstReset.current = false;
      return;
    }
    resetView();
  }, [resetSignal, resetView]);

  /*
   * TICK. Folds the polled price into the forming bar — the same arithmetic
   * an exchange does: a trade inside the current bucket extends that bar's
   * high, low and close; a trade past the boundary opens the next bar.
   *
   * update() touches a single bar, so zoom, pan and the crosshair all survive.
   */
  useEffect(() => {
    const price = priceSeries.current;
    const last = forming.current;
    if (!price || !last || livePrice === undefined || livePrice <= 0) return;

    /*
     * ONLY INTO THE SERIES THIS PRICE BELONGS TO.
     *
     * `drawnSeries` names the market whose bars are on the canvas right now.
     * If it is not this one, the bars are the previous token's and folding
     * today's price into them invents a candle out of two different assets —
     * USDC's $1.00 welded onto the end of SOL's $108 history, which is what
     * flattened the chart into a line between -60 and 140.
     */
    if (drawnSeries.current !== `${seriesKey}|${zone ?? ""}`) return;

    /* Shifted `now`, because `last.time` is shifted: foldLivePrice asks
       whether the clock has crossed into the next bucket, and comparing a
       local-frame bar against a UTC-frame clock would leave the forming bar
       5h30m in the future and never roll it over. */
    /* Where the bar holding NOW starts, worked out in true UTC and then moved
       into the chart's clock: weeks start Monday, months on the 1st, and a
       4h bar in UTC+5:30 starts at 05:30, not at a local multiple of four. */
    const offset = tzOffsetSeconds(zone ?? null);
    const next = foldLivePrice(last, livePrice, barSeconds, Date.now(), (t) => barStart(t, interval) + offset);

    forming.current = next;
    drawOne(next);
    paintIndicators(false);

    /* The drawn series now ends HERE, which the load effect has to know: on a
       rollover this is a bar the server has not produced yet, and this line
       is the only thing standing between the next poll and the throw
       described above. */
    drawnThrough.current = Math.max(drawnThrough.current, next.time);

    setLegend(next);
  }, [livePrice, barSeconds, zone, seriesKey, interval, drawOne, paintIndicators]);

  /*
   * TRADER MOVES. Each cipher fill becomes an arrow on the bar it happened in:
   * up and green under the bar for a buy, down and red over it for a sell,
   * with the trader's handle. Several traders on one bar share one arrow,
   * "@ana +2", or the chart becomes a wall of labels.
   *
   * Only bars the chart actually holds get a mark: the library ties a marker
   * to a bar's time, and a fill older than the loaded history has no bar.
   */
  useEffect(() => {
    const api = marksApi.current;
    if (!api) return;
    if (!marks?.length || candles.length === 0 || barSeconds <= 0) {
      api.setMarkers([]);
      return;
    }
    const offset = tzOffsetSeconds(zone ?? null);
    const bars = new Set(candles.map((c) => c.time));
    const groups = new Map<string, { time: number; side: "buy" | "sell"; handles: string[] }>();
    for (const m of marks) {
      const time = barStart(m.ts, interval);
      if (!bars.has(time)) continue;
      const key = `${time}|${m.side}`;
      const g = groups.get(key) ?? { time, side: m.side, handles: [] };
      if (!g.handles.includes(m.handle)) g.handles.push(m.handle);
      groups.set(key, g);
    }
    const out: SeriesMarker<Time>[] = [...groups.values()]
      .sort((a, b) => a.time - b.time)
      .map((g) => ({
        time: (g.time + offset) as Time,
        position: g.side === "buy" ? "belowBar" : "aboveBar",
        shape: g.side === "buy" ? "arrowUp" : "arrowDown",
        color: g.side === "buy" ? token("--color-up", "#21c95e") : token("--color-down", "#ff622e"),
        text: `@${g.handles[0]}${g.handles.length > 1 ? ` +${g.handles.length - 1}` : ""}`,
      }));
    api.setMarkers(out);
  }, [marks, candles, barSeconds, interval, zone, generation]);

  /*
   * THE CANVAS IS NEVER UNMOUNTED, and this cost an empty chart to learn.
   *
   * This used to `return` a message instead of the chart whenever there were
   * no candles. That takes `box` out of the DOM — and CREATE runs on an empty
   * dependency list, so it does not run again when the div comes back. The
   * chart stayed bound to a div that no longer existed: data arrived, the
   * legend filled in with the right numbers, and the canvas was blank.
   *
   * So the message is a layer over the chart rather than a replacement for
   * it. Emptiness is a state of the series, which the load effect clears, not
   * a reason to take the chart away.
   */
  const empty = candles.length === 0;

  const SPANS: [string, number, Iv][] = [
    ["1D", 86_400, "5m"],
    ["1W", 7 * 86_400, "30m"],
    ["1M", 30 * 86_400, "4h"],
    ["3M", 90 * 86_400, "12h"],
    ["1Y", 365 * 86_400, "1d"],
  ];

  return (
    <div ref={root} className="flex h-full w-full flex-col bg-panel">
      <div className="relative min-h-0 flex-1">
        <div ref={box} className="h-full w-full" />
        {faces && faces.length > 0 && !empty && (
          <ChartFaces faces={faces} candles={candles} interval={interval} zone={zone ?? null} chart={chart} series={priceSeries} />
        )}

        {empty && (
          <div className="absolute inset-0 flex items-center justify-center rounded-2xl border border-line bg-panel">
            <p className="font-sans text-sm text-ash">
              {pending ? `Loading ${name}…` : "No price history for this pool."}
            </p>
          </div>
        )}

        {legend && !empty && (
          <Legend
            bar={legend}
            name={name}
            interval={INTERVAL_META[interval]?.label ?? interval}
            candles={candles}
            showVolume={prefs.volume}
            open={legendOpen}
            onToggle={() => setLegendOpen((o) => !o)}
          >
            {/* What is on the chart, each with a way off it. */}
            {prefs.studies.map((st) => (
              <div key={st.uid} className="pointer-events-auto flex items-center gap-1.5 text-champagne">
                {studyLabel(st)}
                <button onClick={() => removeStudy(st.uid)} aria-label={`Remove ${studyLabel(st)}`} className="text-mute hover:text-champagne">
                  ✕
                </button>
              </div>
            ))}
          </Legend>
        )}
      </div>

      {/*
        * fomo's bottom bar. Left: spans. Right: the clock (and the axis's time
        * zone), then how the price axis is scaled. Every one is live.
        */}
      <div className="flex h-10 shrink-0 items-center gap-1 border-t border-hairline px-2 font-sans text-[13.5px]">
        {SPANS.map(([label, seconds, iv]) => (
          <button key={label} onClick={() => pickSpan(seconds, iv)} className="rounded-md px-2 py-1 text-champagne transition-colors hover:bg-raised">
            {label}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-1">
          {onZone && <TimeZoneBadge zone={zone ?? null} onZone={onZone} up />}
          <span className="mx-1 h-5 w-px bg-[rgba(203,208,235,0.12)]" aria-hidden />
          <ScaleButton on={scaleMode === "percent"} onClick={() => setScaleMode((m) => (m === "percent" ? "normal" : "percent"))} label="Percent scale">
            %
          </ScaleButton>
          <ScaleButton on={scaleMode === "log"} onClick={() => setScaleMode((m) => (m === "log" ? "normal" : "log"))} label="Log scale">
            log
          </ScaleButton>
          <ScaleButton on={autoScale} onClick={() => setAutoScale((a) => !a)} label="Fit prices to the screen">
            auto
          </ScaleButton>
        </div>
      </div>
    </div>
  );
}

function ScaleButton({ on, onClick, label, children }: { on: boolean; onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={on}
      title={label}
      className={`rounded-md px-2 py-1 transition-colors ${on ? "bg-raised text-champagne" : "text-champagne hover:bg-raised"}`}
    >
      {children}
    </button>
  );
}


/*
 * FACES ON THE CHART (31 Dec 2026, the user; fomo draws each thesis author's
 * avatar on the candle it was written in).
 *
 * The chart library's markers are arrows and text, so faces are HTML laid
 * over the canvas: each one is placed at its bar's time and just above that
 * bar's high, and re-placed every animation frame by writing the transform
 * straight onto the element, so panning and zooming move them with the bars
 * without re-rendering React. A face whose bar is off screen is hidden.
 * Several posts in one bar share one face with a count.
 */
function ChartFaces({
  faces,
  candles,
  interval,
  zone,
  chart,
  series,
}: {
  faces: ChartFace[];
  candles: Candle[];
  interval: Interval;
  zone: string | null;
  chart: React.RefObject<IChartApi | null>;
  series: React.RefObject<ISeriesApi<SeriesType> | null>;
}) {
  const offset = tzOffsetSeconds(zone);
  const byTime = new Map(candles.map((c) => [c.time, c]));
  const groups = new Map<number, ChartFace[]>();
  for (const f of faces) {
    const t = barStart(f.ts, interval);
    if (!byTime.has(t)) continue;
    groups.set(t, [...(groups.get(t) ?? []), f]);
  }
  const spots = [...groups.entries()].map(([time, list]) => ({ time, high: byTime.get(time)!.high, list }));
  const els = useRef(new Map<number, HTMLDivElement>());

  useEffect(() => {
    let raf = 0;
    const place = () => {
      const c = chart.current;
      const s = series.current;
      if (c && s) {
        for (const spot of spots) {
          const el = els.current.get(spot.time);
          if (!el) continue;
          const x = c.timeScale().timeToCoordinate((spot.time + offset) as Time);
          const y = s.priceToCoordinate(spot.high);
          if (x === null || y === null) {
            el.style.visibility = "hidden";
          } else {
            el.style.visibility = "visible";
            el.style.transform = `translate(${x - 11}px, ${y - 30}px)`;
          }
        }
      }
      raf = requestAnimationFrame(place);
    };
    raf = requestAnimationFrame(place);
    return () => cancelAnimationFrame(raf);
  });

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {spots.map((spot) => {
        const first = spot.list[0];
        return (
          <div
            key={spot.time}
            ref={(el) => {
              if (el) els.current.set(spot.time, el);
              else els.current.delete(spot.time);
            }}
            className="pointer-events-auto absolute left-0 top-0"
            style={{ visibility: "hidden" }}
          >
            <a href={`/u/${first.handle}`} title={spot.list.map((f) => `@${f.handle}: ${f.body.slice(0, 120)}`).join("\n\n")} className="relative block">
              <Avatar who={first.handle} size={22} />
              {spot.list.length > 1 && (
                <span className="absolute -right-1.5 -top-1.5 rounded-full bg-ink px-1 font-sans text-[9px] font-bold text-champagne ring-1 ring-line">
                  {spot.list.length}
                </span>
              )}
            </a>
          </div>
        );
      })}
    </div>
  );
}
