"use client";

import { useEffect, useState } from "react";
import type { Spark as SparkData } from "@/lib/discover/sparks";
import type { Frame } from "@/lib/discover/view";

/**
 * The row charts, fetched for the rows on the page in batches of forty and
 * kept per window, so switching 24h → 1h → 24h draws from memory.
 * `undefined` = not asked yet, `null` = Jupiter has no history for it.
 */
const kept = new Map<string, SparkData | null>();
const keyOf = (frame: Frame, mint: string) => `${frame}:${mint}`;

export function useSparks(mints: string[], frame: Frame): (mint: string) => SparkData | null | undefined {
  const [, bump] = useState(0);
  const want = mints.join(",");

  useEffect(() => {
    let alive = true;
    const missing = want ? want.split(",").filter((m) => !kept.has(keyOf(frame, m))) : [];
    const batches: string[][] = [];
    for (let i = 0; i < missing.length; i += 40) batches.push(missing.slice(i, i + 40));
    void (async () => {
      for (const b of batches) {
        const r = await fetch(`/api/discover/sparks?frame=${frame}&mints=${b.join(",")}`)
          .then((x) => (x.ok ? x.json() : null))
          .catch(() => null);
        if (!alive) return;
        /* A failed batch is left unasked, so the next render tries again. */
        if (!r?.sparks) continue;
        for (const m of b) kept.set(keyOf(frame, m), r.sparks[m] ?? null);
        bump((n) => n + 1);
      }
    })();
    return () => {
      alive = false;
    };
  }, [want, frame]);

  return (mint) => kept.get(keyOf(frame, mint));
}


/**
 * Price line with a soft fill under it, and the window's volume as thin bars
 * along the bottom. Green or orange by the row's Change figure.
 */
export function Spark({
  data,
  up: change,
  width: W = 120,
  height: H = 40,
}: {
  data: SparkData | null | undefined;
  up?: number | null;
  width?: number;
  height?: number;
}) {
  /* The volume bars' share of the height, in px. */
  const BARS = Math.round(H / 4);
  if (data === undefined) return <span className="block animate-pulse rounded bg-line/40" style={{ width: W, height: H }} />;
  if (data === null || data.c.length < 2) return <span className="block" style={{ width: W, height: H }} />;

  const { c, v } = data;
  const lo = Math.min(...c);
  const hi = Math.max(...c);
  const span = hi - lo || hi || 1;
  const step = W / (c.length - 1);
  const top = 2;
  const room = H - BARS - top - 2;
  const y = (p: number) => top + room - ((p - lo) / span) * room;
  const pts = c.map((p, i) => `${(i * step).toFixed(1)},${y(p).toFixed(1)}`);
  const line = `M${pts.join("L")}`;
  const area = `${line}L${W},${H - BARS}L0,${H - BARS}Z`;
  /* The row's own Change figure decides the colour when there is one, so the
     chart and the number beside it never disagree on direction. */
  const up = change != null ? change >= 0 : c[c.length - 1] >= c[0];
  const vmax = Math.max(...v, 1);
  const bw = Math.max(1, W / v.length - 1);
  const id = `sg-${up ? "u" : "d"}`;

  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className={up ? "text-up" : "text-down"} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.28" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round" />
      {v.map((x, i) => {
        const h = Math.max(0.5, (x / vmax) * BARS);
        return <rect key={i} x={(i * W) / v.length} y={H - h} width={bw} height={h} className="fill-ash/35" />;
      })}
    </svg>
  );
}
