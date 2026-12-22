"use client";

import { useSyncExternalStore } from "react";
import { STUDY_BY_ID } from "./catalog.ts";

/**
 * How the chart is DRAWN: the bar style, volume, and the indicators added.
 *
 * A tiny store of its own rather than props through the terminal, because two
 * components far apart need it — the toolbar in the chart header that changes
 * it, and the chart that draws it — and nothing between them cares. Saved in
 * the browser, so a trader's setup is still there tomorrow, as on TradingView.
 */

export const STYLES = [
  { id: "candles", label: "Candles" },
  { id: "hollow", label: "Hollow candles" },
  { id: "bars", label: "Bars" },
  { id: "heikin", label: "Heikin Ashi" },
  { id: "line", label: "Line" },
  { id: "area", label: "Area" },
  { id: "baseline", label: "Baseline" },
] as const;
export type ChartStyle = (typeof STYLES)[number]["id"];

/**
 * One indicator on the chart. The same indicator can be added twice — an
 * EMA 9 and an EMA 21 are two studies of one definition — so each has its
 * own uid and its own settings.
 */
export interface Study {
  uid: string;
  id: string;
  params: number[];
}

export interface ChartPrefs {
  style: ChartStyle;
  volume: boolean;
  studies: Study[];
}

const KEY = "cipher.chart.v2";
/* The first version (22 Dec 2026, same day) kept a flat list of fixed ids. */
const OLD_KEY = "cipher.chart.v1";
const DEFAULT: ChartPrefs = { style: "candles", volume: true, studies: [] };

let current: ChartPrefs = DEFAULT;
let loaded = false;
const listeners = new Set<() => void>();

const uid = (id: string) => `${id}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Only studies this build knows, with settings of the right shape. */
function clean(raw: unknown): Study[] {
  if (!Array.isArray(raw)) return [];
  const out: Study[] = [];
  for (const s of raw as Partial<Study>[]) {
    const def = s && typeof s.id === "string" ? STUDY_BY_ID.get(s.id) : undefined;
    if (!def) continue;
    const params = def.inputs.map((inp, i) => {
      const v = Array.isArray(s.params) ? Number(s.params[i]) : NaN;
      return Number.isFinite(v) ? v : inp.def;
    });
    out.push({ uid: typeof s.uid === "string" ? s.uid : uid(def.id), id: def.id, params });
  }
  return out;
}

function fromV1(raw: { style?: string; on?: string[] }): ChartPrefs {
  const on = raw.on ?? [];
  const map: Record<string, [string, number[]]> = {
    ma20: ["sma", [20]],
    ema9: ["ema", [9]],
    ema21: ["ema", [21]],
    bb: ["bb", [20, 2]],
    vwap: ["vwap", []],
    rsi: ["rsi", [14]],
    macd: ["macd", [12, 26, 9]],
  };
  const studies = on.filter((k) => map[k]).map((k) => ({ uid: uid(map[k][0]), id: map[k][0], params: map[k][1] }));
  return { style: (raw.style as ChartStyle) ?? "candles", volume: on.includes("vol"), studies: clean(studies) };
}

function load(): ChartPrefs {
  if (loaded || typeof window === "undefined") return current;
  loaded = true;
  try {
    let raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<ChartPrefs> | null;
    if (!raw) {
      const old = JSON.parse(localStorage.getItem(OLD_KEY) ?? "null");
      if (old) raw = fromV1(old);
    }
    const style = STYLES.some((s) => s.id === raw?.style) ? (raw!.style as ChartStyle) : DEFAULT.style;
    current = {
      style,
      volume: typeof raw?.volume === "boolean" ? raw.volume : DEFAULT.volume,
      studies: clean(raw?.studies),
    };
  } catch {
    current = DEFAULT;
  }
  return current;
}

function set(next: ChartPrefs) {
  current = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* Private mode: the choice holds for this visit, which is still right. */
  }
  for (const l of listeners) l();
}

export function setStyle(style: ChartStyle) {
  set({ ...load(), style });
}

export function setVolume(volume: boolean) {
  set({ ...load(), volume });
}

export function addStudy(id: string) {
  const def = STUDY_BY_ID.get(id);
  if (!def) return;
  const p = load();
  set({ ...p, studies: [...p.studies, { uid: uid(id), id, params: def.inputs.map((i) => i.def) }] });
}

export function removeStudy(uidToRemove: string) {
  const p = load();
  set({ ...p, studies: p.studies.filter((s) => s.uid !== uidToRemove) });
}

export function setParams(uidToSet: string, params: number[]) {
  const p = load();
  set({ ...p, studies: p.studies.map((s) => (s.uid === uidToSet ? { ...s, params } : s)) });
}

export function useChartPrefs(): ChartPrefs {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    load,
    () => DEFAULT,
  );
}
