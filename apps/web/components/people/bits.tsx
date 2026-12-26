"use client";

import { useEffect, useId, useState } from "react";
import { money } from "@/lib/format";
import { winRate, type Trader } from "@/lib/people/types";

/**
 * Small pieces the leaderboard and the profile page share, so a trader reads
 * the same on both: the profit line, the signed dollar, the win-rate bar,
 * the demo badge, and the copy sheet.
 */

/** Numbers in Onest, the coin bar's face: the user's pick, 25 Dec 2026. */
export const NUM = "[font-family:var(--font-head)] font-semibold tabular-nums";

export function signed(n: number | null): string {
  if (n === null) return "—";
  /* Cents only where they matter: $78,491 reads, $78,491.00 is noise. */
  const abs = Math.abs(n);
  const body = abs >= 1000 ? `$${Math.round(abs).toLocaleString("en-US")}` : money(abs);
  return `${n >= 0 ? "+" : "−"}${body}`;
}

export const tone = (n: number | null) => (n === null ? "text-champagne" : n >= 0 ? "text-up" : "text-down");

/** Cumulative profit as a line with a soft fill under it. Green when it ends up, red when down. */
export function ProfitLine({ points, height = 36, className = "" }: { points: number[]; height?: number; className?: string }) {
  const id = useId().replace(/:/g, "");
  if (points.length < 2) return <div style={{ height }} className={className} />;
  const lo = Math.min(0, ...points);
  const hi = Math.max(0, ...points);
  const span = hi - lo || 1;
  const w = 100;
  const xy = points.map((p, i) => [(i / (points.length - 1)) * w, height - ((p - lo) / span) * (height - 4) - 2] as const);
  const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join(" ");
  const up = points[points.length - 1] >= 0;
  const color = up ? "var(--color-up)" : "var(--color-down)";
  const zero = height - ((0 - lo) / span) * (height - 4) - 2;
  return (
    <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" className={`w-full ${className}`} style={{ height }} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <line x1="0" x2={w} y1={zero} y2={zero} stroke="var(--color-line)" strokeWidth="1" strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />
      <path d={`${line} L${w} ${height} L0 ${height} Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

/** "62%" over a thin bar, with the sample under it: 31 of 50. */
export function WinBar({ t, wide = false }: { t: Trader; wide?: boolean }) {
  const r = winRate(t);
  return (
    <div className={wide ? "w-full" : "w-[92px]"}>
      <div className="flex items-baseline justify-between gap-2">
        <span className={`${NUM} text-[13.5px] text-champagne`}>{t.trades ? `${Math.round(r)}%` : "—"}</span>
        <span className="text-[11px] tabular-nums text-ash">
          {t.wins}/{t.trades}
        </span>
      </div>
      <div className="mt-1 h-[3px] overflow-hidden rounded-full bg-slate">
        <div className="h-full rounded-full bg-up/80" style={{ width: `${r}%` }} />
      </div>
    </div>
  );
}

export function DemoBadge() {
  return (
    <span
      title="Invented traders for building the screens. Shown on localhost only; the live site shows real people."
      className="rounded-full border border-dashed border-line px-2 py-0.5 text-[11px] font-medium text-ash"
    >
      Demo traders
    </span>
  );
}

/* ─────────────────────────────── copying ─────────────────────────────── */

export interface CopyPlan {
  perTrade: number;
  stopAtPct: number;
}

const KEY = "cipher.copying.v1";

/** Who you copy, and how. Kept in this browser until copy trading is wired. */
export function useCopying(handle: string) {
  const [plan, setPlan] = useState<CopyPlan | null>(null);
  useEffect(() => {
    try {
      const all = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, CopyPlan>;
      setPlan(all[handle] ?? null);
    } catch {
      setPlan(null);
    }
  }, [handle]);
  const save = (next: CopyPlan | null) => {
    try {
      const all = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, CopyPlan>;
      if (next) all[handle] = next;
      else delete all[handle];
      localStorage.setItem(KEY, JSON.stringify(all));
    } catch {
      /* Private mode: the choice lasts for this page only. */
    }
    setPlan(next);
  };
  return { plan, save };
}

/**
 * The copy sheet. Two decisions and nothing else: how much each copied
 * trade spends, and the loss at which copying stops by itself.
 *
 * Honest about what it does today: it records the plan. Copy trading's
 * engine (one pooled swap per leader trade, CLAUDE.md) is not built, so the
 * sheet says no orders are placed yet rather than pretending.
 */
export function CopySheet({
  t,
  plan,
  onSave,
  onClose,
}: {
  t: Trader;
  plan: CopyPlan | null;
  onSave: (p: CopyPlan | null) => void;
  onClose: () => void;
}) {
  const [per, setPer] = useState(String(plan?.perTrade ?? 25));
  const [stop, setStop] = useState(plan?.stopAtPct ?? 30);
  const perN = Number(per) || 0;
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 p-3 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-label={`Copy ${t.name}`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[400px] rounded-[20px] border border-line bg-panel p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between">
          <div>
            <p className="text-[12px] text-ash">Copy trading</p>
            <h2 className="text-[18px] font-semibold text-champagne">Copy {t.name}</h2>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-[20px] leading-none text-ash hover:text-champagne">
            ×
          </button>
        </div>

        <p className="mt-4 text-[12.5px] text-ash">Each time they buy, you buy</p>
        <div className="mt-1.5 flex items-baseline border-b border-line pb-2">
          <span className={`${NUM} text-[30px] text-champagne`}>$</span>
          <input
            value={per}
            onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && setPer(e.target.value)}
            inputMode="decimal"
            aria-label="Dollars per copied trade"
            className={`${NUM} min-w-0 flex-1 bg-transparent text-[30px] text-champagne focus:outline-none`}
          />
        </div>
        <div className="mt-2.5 grid grid-cols-4 gap-1.5">
          {[10, 25, 50, 100].map((n) => (
            <button
              key={n}
              onClick={() => setPer(String(n))}
              className={`min-h-[34px] rounded-[10px] border text-[12.5px] transition-colors ${
                perN === n ? "border-champagne/70 text-champagne" : "border-line text-ash hover:text-champagne"
              }`}
            >
              ${n}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[12px] text-ash">They sell, you sell the same share of your copy.</p>

        <p className="mt-4 text-[12.5px] text-ash">Stop copying if I am down</p>
        <div className="mt-1.5 grid grid-cols-4 gap-1.5">
          {[15, 30, 50, 0].map((n) => (
            <button
              key={n}
              onClick={() => setStop(n)}
              className={`min-h-[34px] rounded-[10px] border text-[12.5px] transition-colors ${
                stop === n ? "border-champagne/70 text-champagne" : "border-line text-ash hover:text-champagne"
              }`}
            >
              {n ? `−${n}%` : "Never"}
            </button>
          ))}
        </div>

        <div className="mt-4 rounded-[14px] bg-ink/60 px-3.5 py-3 text-[12px] leading-relaxed text-ash">
          {t.name} takes <b className="font-semibold text-champagne">10% of the profit</b> they make you, and only
          above your previous high, so you never pay twice for the same gain.
        </div>

        <button
          disabled={perN <= 0}
          onClick={() => {
            onSave({ perTrade: perN, stopAtPct: stop });
            onClose();
          }}
          className="mt-4 min-h-[48px] w-full rounded-[12px] bg-champagne text-[15px] font-semibold text-ink transition-colors hover:bg-white disabled:cursor-not-allowed disabled:bg-transparent disabled:text-ash disabled:ring-1 disabled:ring-line"
        >
          {plan ? "Save" : `Copy with $${perN || 0} a trade`}
        </button>
        {plan && (
          <button
            onClick={() => {
              onSave(null);
              onClose();
            }}
            className="mt-2 w-full text-center text-[12.5px] text-ash hover:text-down"
          >
            Stop copying
          </button>
        )}
        <p className="mt-3 text-center text-[11px] text-mute">Preview: your plan is saved, no orders are placed yet.</p>
      </div>
    </div>
  );
}
