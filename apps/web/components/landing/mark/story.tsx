"use client";

import { useEffect, useRef, useState } from "react";
import { money } from "@/lib/format";
import { ledgerAt, pathTo, priceAt, SOLD_HALF, STOP, STOPPED, TARGET } from "@/lib/landing/story";

/**
 * One sentence, followed to its end. The page holds still while the visitor
 * scrolls a trade through time: it dips, it doubles, it crashes, and the
 * orders placed at the start do the work.
 *
 * Scrolling is the clock, so it runs at the reader's pace, backwards too, and
 * there is nothing to wait for. The path is drawn by hand and says so; the
 * money is computed (lib/landing/story.ts, tested).
 */
const W = 760;
const H = 440;
/* The line stays left of this; the labels have the gutter to its right. */
const PLOT = 600;
const X = (p: number) => 16 + p * (PLOT - 32);
const TOP = 2.62;
const LOW = 0.5;
const Y = (m: number) => 18 + ((TOP - m) / (TOP - LOW)) * (H - 36);

const PARTS: { from: number; title: string; body: string }[] = [
  { from: 0, title: "One order.", body: "The buy fills. The stop loss and the take-profit are placed with it." },
  { from: 0.15, title: "A drawdown. No action needed.", body: "Down 12%. The stop sits at 20%, so the position stays open." },
  { from: 0.36, title: "Target hit. Half is sold.", body: "$196 returns to your balance. The other half stays in the position." },
  { from: 0.77, title: "The reversal. You are out.", body: "The stop loss sells the remainder before the price falls further." },
];

export function Story() {
  const track = useRef<HTMLDivElement>(null);
  const [p, setP] = useState(0);

  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const r = track.current?.getBoundingClientRect();
      if (!r) return;
      const room = r.height - window.innerHeight;
      /* A little still time at each end, so the start and the result can be read. */
      const raw = -r.top / room;
      setP(Math.min(1, Math.max(0, (raw - 0.04) / 0.86)));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  const now = ledgerAt(p);
  const part = PARTS.reduce((k, x, n) => (p >= x.from ? n : k), 0);
  const line = pathTo(p)
    .map(([x, m], k) => `${k ? "L" : "M"}${X(x).toFixed(1)} ${Y(m).toFixed(1)}`)
    .join(" ");
  const up = now.profit >= 0;

  return (
    <section id="story" ref={track} className="relative h-[220svh] scroll-mt-0 border-t border-(--line)">
      <div className="sticky top-0 flex h-[100svh] flex-col justify-center overflow-hidden px-5 pb-5 pt-[76px] sm:px-10">
        <div className="mx-auto grid w-full max-w-[1280px] gap-5 lg:grid-cols-[0.8fr_1.2fr] lg:items-center lg:gap-16">
          <div>
            <p className="mono text-[13px] leading-relaxed text-(--soft) lg:text-[15px]">
              &ldquo;buy $200 of BONK, stop at -20%, sell half at 2x&rdquo;
            </p>
            {/* All four are laid on one spot, so the tallest sets the height. */}
            <div className="mt-4 grid lg:mt-8">
              {PARTS.map((x, k) => (
                <div key={x.title} className="m-part col-start-1 row-start-1" data-on={k === part} aria-hidden={k !== part}>
                  <h2 className="text-balance text-[clamp(30px,4.4vw,62px)] leading-[1.02] tracking-[-0.04em]">{x.title}</h2>
                  <p className="mt-3 max-w-[420px] text-[15.5px] leading-[1.55] text-(--soft) lg:mt-5 lg:text-[18px]">{x.body}</p>
                </div>
              ))}
            </div>
            <div className="mt-6 hidden gap-1.5 lg:flex" aria-hidden="true">
              {PARTS.map((x, k) => {
                const end = PARTS[k + 1]?.from ?? 1;
                const done = Math.min(1, Math.max(0, (p - x.from) / (end - x.from)));
                return (
                  <span key={x.title} className="h-[2px] w-14 overflow-hidden rounded bg-white/15">
                    <span className="block h-full origin-left bg-white" style={{ transform: `scaleX(${done})` }} />
                  </span>
                );
              })}
            </div>
          </div>

          <div>
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="block h-auto w-full"
              role="img"
              aria-label="A price line that dips, doubles and crashes, with half sold at double and the rest sold at the stop"
            >
              {/* Green above what was paid, red below it, with the break exactly
                  on the entry. */}
              <defs>
                <linearGradient id="story-tone" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={Y(TOP)} y2={Y(LOW)}>
                  <stop offset="0" stopColor="var(--mint)" stopOpacity="0.5" />
                  <stop offset={(TOP - 1) / (TOP - LOW)} stopColor="var(--mint)" stopOpacity="0.06" />
                  <stop offset={(TOP - 1) / (TOP - LOW)} stopColor="var(--down)" stopOpacity="0.2" />
                  <stop offset="1" stopColor="var(--down)" stopOpacity="0.6" />
                </linearGradient>
              </defs>
              <path d={`${line} L${X(p).toFixed(1)} ${Y(1)} L${X(0)} ${Y(1)} Z`} fill="url(#story-tone)" />
              <Level m={TARGET} text="Sell half at 2×" short="Sell 2×" tone="var(--up)" done={p >= SOLD_HALF} />
              <Level m={1} text="Bought here" short="Bought" tone="var(--soft)" done={false} />
              <Level m={STOP} text="Stop, 20% below" short="Stop" tone="var(--down)" done={p >= STOPPED} under />
              <path
                d={line}
                fill="none"
                stroke="#fff"
                strokeWidth={2.5}
                strokeLinejoin="round"
                strokeLinecap="round"
                opacity={p >= STOPPED ? 0.45 : 1}
              />
              <Fill at={0} m={1} on tone="#fff" />
              <Fill at={SOLD_HALF} m={TARGET} on={p >= SOLD_HALF} tone="var(--up)" />
              <Fill at={STOPPED} m={STOP} on={p >= STOPPED} tone="var(--down)" />
              {p < STOPPED && <circle cx={X(p)} cy={Y(priceAt(p))} r={5} fill="#fff" />}
            </svg>

            <dl className="mt-3 grid grid-cols-3 border-t border-(--line) pt-4 lg:mt-5 lg:pt-5">
              <Figure label="Still in the coin" value={money(now.holding)} />
              <Figure label="Back in cash" value={money(now.banked)} />
              <Figure
                label="On your $200"
                value={`${up ? "+" : "−"}${money(Math.abs(now.profit))}`}
                tone={Math.abs(now.profit) < 1.5 ? "" : up ? "text-(--up)" : "text-(--down)"}
              />
            </dl>
            <p className="mt-4 text-[12.5px] leading-relaxed text-(--soft)">
              Illustrative example with actual fees. In fast markets a stop can fill below its trigger price.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function Level({
  m,
  text,
  short,
  tone,
  done,
  under,
}: {
  m: number;
  text: string;
  short: string;
  tone: string;
  done: boolean;
  under?: boolean;
}) {
  const at = { x: W - 2, y: Y(m) + (under ? 10 : 5), textAnchor: "end" as const, fill: tone };
  const tick = done ? " ✓" : "";
  return (
    <g opacity={done ? 1 : 0.75}>
      <line x1={0} x2={PLOT} y1={Y(m)} y2={Y(m)} stroke={tone} strokeOpacity={0.6} strokeDasharray={done ? "none" : "3 7"} />
      <text {...at} className="m-level max-sm:hidden">
        {text + tick}
      </text>
      <text {...at} className="m-level sm:hidden">
        {short + tick}
      </text>
    </g>
  );
}

function Fill({ at, m, on, tone }: { at: number; m: number; on: boolean; tone: string }) {
  return (
    <g className="m-fill" data-on={on} style={{ transformOrigin: `${X(at)}px ${Y(m)}px` }}>
      <circle cx={X(at)} cy={Y(m)} r={15} fill={tone} opacity={0.18} />
      <circle cx={X(at)} cy={Y(m)} r={6} fill="var(--ground)" stroke={tone} strokeWidth={2.5} />
    </g>
  );
}

function Figure({ label, value, tone = "" }: { label: string; value: string; tone?: string }) {
  return (
    <div className="pr-2">
      <dt className="text-[12px] leading-tight text-(--soft) lg:text-[13.5px]">{label}</dt>
      <dd className={`mt-1 text-[21px] tabular-nums tracking-[-0.03em] sm:text-[28px] lg:text-[36px] ${tone}`}>{value}</dd>
    </div>
  );
}
