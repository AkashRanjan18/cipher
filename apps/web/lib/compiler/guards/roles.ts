import type { OrderSpec, Trigger } from "@cipher/shared";

/**
 * A NUMBER SAID AS A STOP IS A STOP, AND "HALF" IS HALF.
 *
 * unplacedNumbers() asks whether each number landed SOMEWHERE. It never asked
 * where. "buy eth, sl $3400" bought $3,400 of ETH with no stop at all: the
 * 3400 was in the order, as the size (the generated exam, 19 Dec 2026).
 *
 *   level   the number after "stop", "sl", "target", "tp" is where an exit
 *           fires, never how much is traded
 *   share   "half", "a third", "a quarter", "the rest" is the size of
 *           something in the order
 *
 * True when the order gives a number or a share a job it was not said for.
 * choose.ts treats such a reading as incomplete, whichever reader made it.
 */
const LEVEL =
  /\b(stop(?:\s*loss)?|sl|target|tp|take\s*profits?)\s+(?:(?:is|it|all|everything|out|(?:the\s+)?rest|half|(?:a\s+)?(?:third|quarter|half)|\d+%)\s+(?:(?:of|on)\s+(?:it|them|that)\s+)?)?(?:(?:at|of|to|on|@|below|under|above|around)\s+)?([-+]?)\s*(\$?)\s*(\d[\d,]*(?:\.\d+)?)\s*([km](?![a-z]))?\s*(%|x\b)?(\s+(?:of|at|when|if)\b)?/g;

const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1e-12, Math.abs(b) * 0.005);

/* "stop the rest at 15% more" must not come back as a sale 15% UP: a stop's
   percentage is a fall, whatever else the sentence says. */
function fires(t: Trigger, n: number, stop: boolean): boolean {
  if (t.kind === "priceAbsolute") return near(t.value, n);
  if (t.kind === "priceMultiple") return (!stop || t.value < 1) && (near(t.value, n) || near(Math.abs(t.value - 1) * 100, n));
  if (t.kind === "drawdownFromEntry" || t.kind === "trailingStop") return near(t.percent, n);
  return true;
}

export function wrongRole(said: string, spec: OrderSpec, price?: number): boolean {
  const s = said.toLowerCase();
  /*
   * "STOP" WAS SAID, SO THERE IS A STOP. Any exit at a price used to count,
   * so a target answered for a stop that had been dropped. The worst thing
   * Sana can do quietly is leave somebody unprotected.
   */
  if (/\b(?:stop|stoploss|sl)\b/.test(s)) {
    const from = spec.entry?.side === "buy" && spec.entry.trigger?.kind === "priceAbsolute" ? spec.entry.trigger.value : price;
    const below = (t: Trigger) =>
      t.kind === "drawdownFromEntry" || t.kind === "trailingStop" || (t.kind === "priceMultiple" && t.value < 1) ||
      (t.kind === "priceAbsolute" && (t.direction ? t.direction === "below" : from === undefined || t.value < from));
    const own = spec.entry?.side === "sell" ? spec.entry.trigger : null;
    if (!spec.exits.some((x) => below(x.trigger)) && !(own && (own.kind === "priceAbsolute" || below(own)))) return true;
  }
  /* A market cap read as a price was converted on purpose, and says so. */
  if (!spec.conversions?.length) {
    const levels = [...spec.exits.map((x) => x.trigger), ...(spec.entry?.side === "sell" && spec.entry.trigger ? [spec.entry.trigger] : [])];
    for (const m of s.matchAll(LEVEL)) {
      /* "take profit 50% at 150", "stop 30% of it at 90": a share, not a level. */
      if (m[6] === "%" && m[7] && !m[2]) continue;
      let n = Number(m[4].replace(/,/g, ""));
      if (m[5] === "k") n *= 1_000;
      if (m[5] === "m") n *= 1_000_000;
      if (n > 0 && !levels.some((t) => fires(t, n, /^(?:stop|sl)/.test(m[1])))) return true;
    }
  }

  const shares = [...(spec.entry?.side === "sell" ? [spec.entry.amount] : []), ...spec.exits.map((x) => x.amount)]
    .flatMap((a) => (a.kind === "percentOfPosition" ? [a.value] : []));
  const left = [...shares];
  const take = (v: number) => {
    const i = left.findIndex((x) => Math.abs(x - v) <= 1);
    if (i === -1) return false;
    left.splice(i, 1);
    return true;
  };
  for (const m of s.matchAll(/\b(half|third|quarter)\b(?!\s+(?:a\s+)?(?:sol|eth|btc|coin|token|k\b|grand|million|the\s+price))/g)) {
    /* "the other half": a share like any other. "2 thirds" is digits' job. */
    if (/(?:\d|two|three)\s+$/.test(s.slice(0, m.index)) || /\band\s+a\s+$/.test(s.slice(0, m.index))) continue;
    if (!take(m[1] === "half" ? 50 : m[1] === "third" ? 33 : 25)) return true;
  }
  /*
   * "The rest" is what the other exits leave, so some exit has to be exactly
   * that. "sell 10% at 2x, the rest at 3x" needs a 90. On its own ("sell the
   * rest of my sol") it is everything left, and there is nothing to add up.
   */
  if (/\b(?:the\s+rest|remaining|remainder)\b/.test(s) && shares.length > 1) {
    const sums = (skip: number) => shares.reduce<number[]>((acc, v, i) => (i === skip ? acc : [...acc, ...acc.map((a) => a + v)]), [0]).slice(1);
    if (shares.length <= 8 && !shares.some((v, i) => sums(i).some((x) => Math.abs(100 - x - v) <= 1.5))) return true;
  }
  return false;
}
