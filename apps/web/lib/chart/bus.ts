/**
 * Commands for the chart from controls that do not own it.
 *
 * The screenshot and fullscreen buttons sit in the chart header (fomo's
 * layout), while the canvas belongs to price-chart.tsx two components away.
 * A window event carries the request across rather than a ref threaded
 * through the terminal, which owns neither.
 */

export type ChartCommand = "screenshot" | "fullscreen";

const EVENT = "cipher:chart";

export function sendChartCommand(cmd: ChartCommand) {
  window.dispatchEvent(new CustomEvent<ChartCommand>(EVENT, { detail: cmd }));
}

export function onChartCommand(fn: (cmd: ChartCommand) => void): () => void {
  const handler = (e: Event) => fn((e as CustomEvent<ChartCommand>).detail);
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}

const SUBSCRIPT = "₀₁₂₃₄₅₆₇₈₉";

/**
 * A tiny price the way fomo writes it: 0.000001907 → "0.0₅1907", the
 * subscript counting the zeros after the point. Four or more zeros only;
 * "0.0019" is short enough to read as it is.
 */
export function subZeros(s: string): string {
  const m = s.match(/^(-?)0\.(0{4,})(\d+)$/);
  if (!m) return s;
  const count = String(m[2].length)
    .split("")
    .map((d) => SUBSCRIPT[Number(d)])
    .join("");
  return `${m[1]}0.0${count}${m[3]}`;
}
