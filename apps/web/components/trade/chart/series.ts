import {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  LineStyle,
  LineType,
  type IChartApi,
  type ISeriesApi,
  type SeriesType,
} from "lightweight-charts";
import type { Candle } from "@/lib/market";
import type { ChartStyle, Study } from "@/lib/chart/prefs";
import { heikinAshi, heikinAshiBar } from "@/lib/chart/indicators";
import { STUDY_BY_ID, type Bars, type Ctx, type Out } from "@/lib/chart/catalog";

/**
 * The price series in each chart style, and the indicator lines around it.
 *
 * Out of price-chart.tsx, which owns the data flow (loads, polls, live ticks,
 * time zones, older pages) and should not also have to know how a Heikin Ashi
 * bar or a MACD pane is drawn. That file calls in here; nothing here fetches.
 */

export interface Palette {
  up: string;
  down: string;
  line: string;
}

/** Hex → rgba. The canvas wants literal colours, never CSS variables. */
export function wash(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

export const isOhlc = (s: ChartStyle) => s === "candles" || s === "hollow" || s === "bars" || s === "heikin";

/** A new price series of the chosen style. */
export function addPriceSeries(c: IChartApi, style: ChartStyle, p: Palette): ISeriesApi<SeriesType> {
  switch (style) {
    case "hollow":
      /* TradingView's hollow candles: a rising bar is drawn as an outline,
         a falling one filled. */
      return c.addSeries(CandlestickSeries, {
        upColor: "rgba(0,0,0,0)",
        downColor: p.down,
        borderVisible: true,
        borderUpColor: p.up,
        borderDownColor: p.down,
        wickUpColor: p.up,
        wickDownColor: p.down,
      });
    case "bars":
      return c.addSeries(BarSeries, { upColor: p.up, downColor: p.down, thinBars: false });
    case "line":
      return c.addSeries(LineSeries, { color: p.line, lineWidth: 2 });
    case "area":
      return c.addSeries(AreaSeries, {
        lineColor: p.line,
        topColor: wash(p.line, 0.32),
        bottomColor: wash(p.line, 0),
        lineWidth: 2,
      });
    case "baseline":
      return c.addSeries(BaselineSeries, {
        topLineColor: p.up,
        topFillColor1: wash(p.up, 0.26),
        topFillColor2: wash(p.up, 0.02),
        bottomLineColor: p.down,
        bottomFillColor1: wash(p.down, 0.02),
        bottomFillColor2: wash(p.down, 0.26),
        lineWidth: 2,
      });
    case "candles":
    case "heikin":
    default:
      return c.addSeries(CandlestickSeries, {
        upColor: p.up,
        downColor: p.down,
        borderVisible: false,
        wickUpColor: p.up,
        wickDownColor: p.down,
      });
  }
}

/**
 * Raw bars into what the series of this style takes.
 *
 * Heikin Ashi has to remember its own last two bars: each one is built from
 * the HA bar before it, and the live tick rewrites the forming bar many times
 * before the next one opens.
 */
export class Presenter {
  private style: ChartStyle;
  private ha: { time: number; bar: Candle; prev: Candle | null } | null = null;

  constructor(style: ChartStyle) {
    this.style = style;
  }

  all(bars: Candle[]): unknown[] {
    if (this.style === "heikin") {
      const h = heikinAshi(bars);
      this.ha = h.length ? { time: h[h.length - 1].time, bar: h[h.length - 1], prev: h[h.length - 2] ?? null } : null;
      return h;
    }
    if (isOhlc(this.style)) return bars;
    return bars.map((b) => ({ time: b.time, value: b.close }));
  }

  one(b: Candle): unknown {
    if (this.style === "heikin") {
      const h = this.ha;
      const prev = !h ? null : b.time === h.time ? h.prev : h.bar;
      const bar = heikinAshiBar(b, prev);
      this.ha = { time: b.time, bar, prev };
      return bar;
    }
    if (isOhlc(this.style)) return b;
    return { time: b.time, value: b.close };
  }
}

/** Bars as the catalogue reads them: one array per field. */
function toBars(candles: Candle[]): Bars {
  return {
    t: candles.map((c) => c.time),
    o: candles.map((c) => c.open),
    h: candles.map((c) => c.high),
    l: candles.map((c) => c.low),
    c: candles.map((c) => c.close),
    v: candles.map((c) => c.volume),
  };
}

/*
 * An indicator pane's axis. The chart's own formatter is built for prices,
 * where a memecoin needs nine places; RSI reads "70.00", OBV in the millions
 * reads "4.2M", and a MACD on a coin at 0.000002 needs three significant
 * figures wherever the decimal point falls.
 */
function paneFormat(v: number): string {
  const a = Math.abs(v);
  if (a === 0) return "0";
  if (a >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `${(v / 1e3).toFixed(1)}k`;
  if (a >= 100) return v.toFixed(1);
  if (a >= 1) return v.toFixed(2);
  return v.toPrecision(3);
}

interface Drawn {
  series: ISeriesApi<SeriesType>;
  /** Time of the newest point given to it: update() may never go older. */
  last: number;
}

/**
 * Every indicator on the chart, from the catalogue (lib/chart/catalog.ts).
 *
 * Each study's lines become series, keyed `uid:index`, created when it is
 * added and removed when it is taken off. A study that lives in its own pane
 * gets the next pane down, in the order the studies were added; when that
 * order changes the pane studies are rebuilt, because lightweight-charts
 * numbers panes by position and drops one when its last series goes.
 */
export class StudyLayer {
  private chart: IChartApi;
  private drawn = new Map<string, Drawn>();
  private paneOrder = "";

  constructor(chart: IChartApi) {
    this.chart = chart;
  }

  /** `full` redraws every point; otherwise only the newest moves, which is all a live tick changes. */
  paint(candles: Candle[], studies: readonly Study[], ctx: Ctx, full: boolean) {
    const bars = toBars(candles);
    const own = studies.filter((s) => STUDY_BY_ID.get(s.id)?.pane === "own");
    const order = own.map((s) => s.uid).join("|");
    if (order !== this.paneOrder) {
      const ownUids = new Set(this.paneOrder.split("|"));
      for (const [k, d] of this.drawn) {
        if (ownUids.has(k.split(":")[0])) {
          this.chart.removeSeries(d.series);
          this.drawn.delete(k);
        }
      }
      this.paneOrder = order;
    }

    const wanted = new Set<string>();
    let madePane = false;

    for (const study of studies) {
      const def = STUDY_BY_ID.get(study.id);
      if (!def) continue;
      let outs: Out[];
      try {
        outs = candles.length ? def.run(bars, study.params, ctx) : [];
      } catch {
        /* One indicator's arithmetic must never take the chart down. */
        outs = [];
      }
      const pane = def.pane === "price" ? 0 : own.findIndex((s) => s.uid === study.uid) + 1;

      outs.forEach((out, k) => {
        const key = `${study.uid}:${k}`;
        wanted.add(key);
        let d = this.drawn.get(key);
        const fresh = !d;
        if (!d) {
          d = { series: this.make(out, pane, def.pane === "own", k === 0 ? def.levels : undefined), last: 0 };
          this.drawn.set(key, d);
          if (pane > 0) madePane = true;
        }
        const points: { time: number; value: number; color?: string }[] = [];
        out.values.forEach((value, i) => {
          if (!Number.isFinite(value)) return;
          const color = out.colors?.[i];
          points.push(color ? { time: bars.t[i], value, color } : { time: bars.t[i], value });
        });
        if (full || fresh) {
          d.series.setData(points as never);
          d.last = points.length ? points[points.length - 1].time : 0;
        } else if (points.length) {
          const p = points[points.length - 1];
          /* update() throws on a time older than the newest point, and a
             throw inside a React effect stops every effect after it. */
          if (p.time >= d.last) {
            d.series.update(p as never);
            d.last = p.time;
          }
        }
      });
    }

    for (const [k, d] of this.drawn) {
      if (!wanted.has(k)) {
        this.chart.removeSeries(d.series);
        this.drawn.delete(k);
      }
    }

    /* Price keeps most of the height; each indicator pane gets a slice of it. */
    if (madePane) this.chart.panes().forEach((p, i) => p.setStretchFactor(i === 0 ? 4 : 1));
  }

  private make(out: Out, pane: number, ownPane: boolean, levels?: number[]): ISeriesApi<SeriesType> {
    const common = {
      lastValueVisible: ownPane && !out.quiet,
      priceLineVisible: false,
      ...(ownPane ? { priceFormat: { type: "custom" as const, minMove: 1e-12, formatter: paneFormat } } : {}),
    };
    let s: ISeriesApi<SeriesType>;
    if (out.kind === "hist") {
      s = this.chart.addSeries(HistogramSeries, { ...common, color: out.color ?? GREY }, pane);
    } else {
      s = this.chart.addSeries(
        LineSeries,
        {
          ...common,
          color: out.color ?? GREY,
          lineWidth: out.width ?? 1,
          lineStyle: out.dashed ? LineStyle.Dashed : LineStyle.Solid,
          lineType: out.steps ? LineType.WithSteps : LineType.Simple,
          lineVisible: out.kind !== "points",
          pointMarkersVisible: out.kind === "points",
          pointMarkersRadius: 2,
          crosshairMarkerVisible: false,
        },
        pane,
      );
    }
    for (const level of levels ?? []) {
      s.createPriceLine({ price: level, color: "rgba(203,208,235,0.25)", lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: "" });
    }
    return s;
  }

  /** The chart is going away; its series go with it. */
  forget() {
    this.drawn.clear();
    this.paneOrder = "";
  }
}

const GREY = "#7f8aa3";
