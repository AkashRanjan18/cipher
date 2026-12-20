import { EXAMPLES } from "@/lib/landing/examples";

/**
 * What one sentence puts on a chart: the ladder example from
 * lib/landing/examples.ts drawn as the lines it creates (entry, the stop,
 * two targets) with a price path that walks through them.
 *
 * It is a DIAGRAM and says so in its corner. The price path is drawn by hand
 * to show the orders working; it is not any coin's history, and labelling
 * it keeps the page inside CLAUDE.md's rule that nothing on it is invented.
 */
const LADDER = EXAMPLES[1];

const W = 760;
const H = 380;
const Y = { tp2: 78, tp1: 158, entry: 292, stop: 352 };
/* The price path stays left of this; the labels live in the gutter right of it. */
const PLOT = 600;
const RAW: [number, number][] = [
  [24, 292], [70, 306], [112, 322], [150, 314], [188, 290], [228, 300], [270, 252], [310, 262],
  [352, 214], [392, 186], [424, 158], [462, 138], [494, 152], [534, 116], [570, 96], [604, 78],
  [640, 64], [676, 82], [712, 70], [740, 58],
];
const PATH = RAW.map(([x, y]) => [(x / 740) * PLOT, y] as [number, number]);
const AT = (x: number) => (x / 740) * PLOT;

function Level({ y, label, note, tone }: { y: number; label: string; note: string; tone: "up" | "down" | "mute" }) {
  const c = tone === "up" ? "var(--up)" : tone === "down" ? "var(--down)" : "var(--n-mute)";
  return (
    <g>
      <line x1={0} x2={PLOT + 16} y1={y} y2={y} stroke={c} strokeOpacity={tone === "mute" ? 0.5 : 0.75} strokeDasharray="5 6" />
      <text x={W - 10} y={y + 4} textAnchor="end" className="mono max-sm:hidden" fontSize={12} fill={c} fontWeight={600}>
        {label}
      </text>
      <text x={8} y={y - 8} className="mono max-sm:hidden" fontSize={11} fill="var(--n-mute)">
        {note}
      </text>
    </g>
  );
}

/* On a phone the drawing shrinks to half size and its labels with it, so they
   are set underneath as ordinary text instead, top line first. */
const KEY: [string, string][] = [
  ["SELL 25% · 3×", "text-(--up)"],
  ["SELL 25% · 2×", "text-(--up)"],
  ["BUY $1K", "text-(--n-mute)"],
  ["STOP 50% · −15%", "text-(--down)"],
];

export function OrderChart() {
  const d = PATH.map(([x, y], k) => `${k ? "L" : "M"}${x} ${y}`).join(" ");
  return (
    <div className="overflow-hidden rounded-2xl border border-(--n-line) bg-(--n-950)">
      <div className="flex items-center justify-between border-b border-(--n-line) px-5 py-3">
        <p className="mono truncate text-[12.5px] text-(--n-text)">
          <span className="text-(--n-mute)">&gt; </span>
          {LADDER.say}
        </p>
        <p className="ml-4 shrink-0 text-[11px] text-(--n-mute)">Diagram</p>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label="A buy with two take-profit levels above it and a stop loss below it">
        <Level y={Y.tp2} label="SELL 25% · 3×" note="target 2" tone="up" />
        <Level y={Y.tp1} label="SELL 25% · 2×" note="target 1" tone="up" />
        <Level y={Y.entry} label="BUY $1K" note="entry" tone="mute" />
        <Level y={Y.stop} label="STOP 50% · −15%" note="stop loss" tone="down" />
        <path d={d} fill="none" stroke="var(--n-text)" strokeWidth={2} strokeLinejoin="round" className="home-draw" />
        {[
          [424, Y.tp1],
          [604, Y.tp2],
        ].map(([x, y]) => (
          <circle key={x} cx={AT(x)} cy={y} r={5} fill="var(--n-950)" stroke="var(--up)" strokeWidth={2} />
        ))}
        <circle cx={AT(24)} cy={Y.entry} r={4} fill="var(--n-text)" />
      </svg>
      <ul className="mono grid grid-cols-2 gap-x-4 gap-y-2 border-t border-(--n-line) px-5 py-4 text-[12.5px] font-semibold sm:hidden">
        {KEY.map(([t, c]) => (
          <li key={t} className={c}>
            {t}
          </li>
        ))}
      </ul>
    </div>
  );
}
