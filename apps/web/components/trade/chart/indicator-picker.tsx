"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GROUPS, STUDIES, STUDY_BY_ID, type Group } from "@/lib/chart/catalog";
import { addStudy, removeStudy, setParams, setVolume, useChartPrefs, type Study } from "@/lib/chart/prefs";

/**
 * The indicator catalogue, as a window over the page (22 Dec 2026, "give me
 * all the indicators possible").
 *
 * Laid out like TradingView's: search across everything, or browse by
 * category; a click adds it, and adding the same one twice is allowed
 * (an EMA 9 and an EMA 21). What is on the chart is listed under "On chart",
 * where each one's settings can be changed or it can be taken off.
 */

/** "Moving Average Exponential (EMA)" → "EMA"; names without a short form stay whole. */
export function shortName(id: string): string {
  const name = STUDY_BY_ID.get(id)?.name ?? id;
  return name.match(/\(([^)]+)\)$/)?.[1] ?? name;
}

/** "EMA 9", "MACD 12, 26, 9" — what the study is, in one glance. */
export function studyLabel(s: Study): string {
  const p = s.params.map((v) => String(Number(v.toFixed(4))));
  return p.length ? `${shortName(s.id)} ${p.join(", ")}` : shortName(s.id);
}

type Tab = "on" | "all" | Group;

export function IndicatorPicker({ onClose }: { onClose: () => void }) {
  const prefs = useChartPrefs();
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<Tab>(prefs.studies.length ? "on" : "all");
  const [editing, setEditing] = useState<string | null>(null);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    search.current?.focus({ preventScroll: true });
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const q = query.trim().toLowerCase();
  const list = useMemo(() => {
    const all = [...STUDIES].sort((a, b) => a.name.localeCompare(b.name));
    if (q) return all.filter((s) => s.name.toLowerCase().includes(q) || s.id.includes(q));
    if (tab === "all" || tab === "on") return all;
    return all.filter((s) => s.group === tab);
  }, [q, tab]);

  const added = (id: string) => prefs.studies.filter((s) => s.id === id).length;

  /* Into <body>: the header it opens from has a backdrop filter, and a
     fixed element inside one is fixed to it, not to the screen. */
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-start justify-center bg-black/60 p-0 backdrop-blur-[2px] sm:items-center sm:p-6" onPointerDown={onClose}>
      <div
        role="dialog"
        aria-label="Indicators"
        onPointerDown={(e) => e.stopPropagation()}
        className="flex h-full w-full flex-col overflow-hidden border border-line bg-panel shadow-2xl sm:h-[min(620px,88vh)] sm:max-w-[760px] sm:rounded-2xl"
      >
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <h2 className="font-sans text-[15px] font-semibold text-champagne">Indicators</h2>
          <span className="font-sans text-[12px] text-mute">{STUDIES.length} available</span>
          <button onClick={onClose} aria-label="Close" className="ml-auto rounded-md px-2 py-1 text-ash hover:bg-raised hover:text-champagne">
            ✕
          </button>
        </div>

        <div className="border-b border-line px-4 py-2.5">
          <input
            ref={search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search — RSI, Ichimoku, VWAP…"
            className="w-full rounded-lg border border-line bg-slate px-3 py-2 font-sans text-[13px] text-champagne placeholder:text-mute focus:outline-none"
          />
        </div>

        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          {/* Categories: a strip on a phone, a column on a desktop. */}
          <nav className="flex shrink-0 gap-1 overflow-x-auto border-b border-line px-3 py-2 sm:w-[190px] sm:flex-col sm:overflow-visible sm:border-b-0 sm:border-r sm:py-3">
            {(["on", "all", ...GROUPS] as Tab[]).map((t) => (
              <button
                key={t}
                onClick={() => {
                  setTab(t);
                  setQuery("");
                }}
                className={`shrink-0 rounded-md px-2.5 py-1.5 text-left font-sans text-[12.5px] transition-colors ${
                  tab === t && !q ? "bg-raised text-champagne" : "text-ash hover:text-champagne"
                }`}
              >
                {t === "on" ? `On chart${prefs.studies.length ? ` · ${prefs.studies.length}` : ""}` : t === "all" ? "All" : t}
              </button>
            ))}
          </nav>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {tab === "on" && !q ? (
              <ul className="py-1">
                <li className="flex items-center gap-3 px-4 py-2.5">
                  <span className="flex-1 font-sans text-[13px] text-champagne">Volume</span>
                  <Toggle on={prefs.volume} onChange={setVolume} />
                </li>
                {prefs.studies.length === 0 && (
                  <li className="px-4 py-6 font-sans text-[13px] text-mute">
                    No indicators on the chart. Pick one from All, or search above.
                  </li>
                )}
                {prefs.studies.map((s) => (
                  <li key={s.uid} className="border-t border-hairline">
                    <div className="flex items-center gap-2 px-4 py-2.5">
                      <span className="min-w-0 flex-1 truncate font-sans text-[13px] text-champagne">{studyLabel(s)}</span>
                      {(STUDY_BY_ID.get(s.id)?.inputs.length ?? 0) > 0 && (
                        <button
                          onClick={() => setEditing(editing === s.uid ? null : s.uid)}
                          className="rounded-md px-2 py-1 font-sans text-[12px] text-ash hover:bg-raised hover:text-champagne"
                        >
                          {editing === s.uid ? "Done" : "Settings"}
                        </button>
                      )}
                      <button
                        onClick={() => removeStudy(s.uid)}
                        aria-label={`Remove ${studyLabel(s)}`}
                        className="rounded-md px-2 py-1 font-sans text-[12px] text-ash hover:bg-raised hover:text-down"
                      >
                        Remove
                      </button>
                    </div>
                    {editing === s.uid && <Settings study={s} />}
                  </li>
                ))}
              </ul>
            ) : (
              <ul className="py-1">
                {list.length === 0 && <li className="px-4 py-6 font-sans text-[13px] text-mute">Nothing matches “{query}”.</li>}
                {list.map((def) => {
                  const n = added(def.id);
                  return (
                    <li key={def.id}>
                      <button
                        onClick={() => addStudy(def.id)}
                        className="flex w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-raised"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-sans text-[13px] text-champagne">{def.name}</span>
                          <span className="block font-sans text-[11px] text-mute">
                            {def.group} · {def.pane === "price" ? "on the price" : "own pane"}
                          </span>
                        </span>
                        {n > 0 && <span className="shrink-0 rounded-full bg-raised px-2 py-0.5 font-mono text-[10.5px] text-champagne">on ×{n}</span>}
                        <span className="shrink-0 font-sans text-[18px] leading-none text-ash">+</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Settings({ study }: { study: Study }) {
  const def = STUDY_BY_ID.get(study.id);
  if (!def) return null;
  return (
    <div className="grid grid-cols-2 gap-2 px-4 pb-3 sm:grid-cols-3">
      {def.inputs.map((inp, i) => (
        <label key={inp.name} className="flex flex-col gap-1">
          <span className="font-sans text-[11px] text-mute">{inp.name}</span>
          <input
            type="number"
            inputMode="decimal"
            step={inp.step ?? 1}
            min={inp.min}
            defaultValue={study.params[i]}
            onChange={(e) => {
              const v = Number(e.target.value);
              /* A half-typed number is not a setting; only a real one redraws. */
              if (!Number.isFinite(v) || e.target.value === "" || (inp.min !== undefined && v < inp.min)) return;
              const next = study.params.slice();
              next[i] = v;
              setParams(study.uid, next);
            }}
            className="w-full rounded-md border border-line bg-slate px-2 py-1.5 font-mono text-[12.5px] text-champagne focus:outline-none"
          />
        </label>
      ))}
    </div>
  );
}

function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className={`relative h-5 w-9 rounded-full transition-colors ${on ? "bg-champagne" : "bg-raised"}`}
    >
      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-ink transition-[left] ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}
