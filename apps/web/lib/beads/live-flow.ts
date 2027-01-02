/**
 * Volume, trades and net buying that move with every trade, between
 * Jupiter's reads.
 *
 * 2 Jan 2027, the user: "I want to have it in real time." Jupiter's figures
 * arrive every five seconds and are themselves a few seconds old, so V, TX
 * and NB sat still while the price beside them moved. The relay sees every
 * trade on a watched coin as it lands and sends its size and side; this adds
 * them to Jupiter's last figures until Jupiter's next read.
 *
 * Two traps, and the rule for each:
 *
 *   LAG       Jupiter's next read may not include the trades we already
 *             added, so replacing our total with it would make volume jump
 *             DOWN. At each read the figure on screen becomes a floor the
 *             new one cannot go under, for FLOOR_MS — never a sum, so a
 *             trade is counted once whether Jupiter has it yet or not.
 *   WINDOW    Over 24 hours, volume can legitimately fall as old trades leave
 *             the window. The floor expires, so after FLOOR_MS Jupiter's own
 *             figure stands again.
 *
 * Net buying has no floor: it can rightly go either way.
 *
 * cipher: the relay reads trades per slot (PoolTracker), so several trades
 * in one slot arrive as one. Between reads the count can run a little low,
 * never high; each Jupiter read corrects it.
 */

export interface Activity {
  volumeUsd: number | null;
  netBuyUsd: number | null;
  buys: number | null;
  sells: number | null;
}

/** One coin's line from the relay's /prices stream (apps/indexer/src/relay.ts). */
export interface RelayLine {
  m: string;
  usd: number;
  sol: number;
  l?: number;
  b?: number;
  s?: number;
  bv?: number;
  sv?: number;
}

export interface Flow {
  /** Added since Jupiter's last read, in USD and counts. */
  addV: number;
  addNb: number;
  addB: number;
  addS: number;
  /** What was on screen at Jupiter's last read, and when. */
  floor: { v: number; b: number; s: number; at: number } | null;
  /** SOL in the coin's pool or curve, with the SOL price it came with. */
  liqSol: number | null;
  solUsd: number | null;
  /** The pool's SOL when Jupiter last read the coin: what its liquidity figure was measured against. */
  liqAtRead: number | null;
}

/** How long Jupiter gets to catch up with the trades already on screen. */
export const FLOOR_MS = 60_000;

export const EMPTY_FLOW: Flow = { addV: 0, addNb: 0, addB: 0, addS: 0, floor: null, liqSol: null, solUsd: null, liqAtRead: null };

/** A relay line in. Its trades are summed; its pool figure replaces the last. */
export function addLine(f: Flow | undefined, line: RelayLine): Flow {
  const was = f ?? EMPTY_FLOW;
  const solUsd = line.sol > 0 && line.usd > 0 ? line.usd / line.sol : was.solUsd;
  const bv = line.bv ?? 0;
  const sv = line.sv ?? 0;
  const px = solUsd ?? 0;
  const liqSol = typeof line.l === "number" && Number.isFinite(line.l) && line.l > 0 ? line.l : was.liqSol;
  return {
    addV: was.addV + (bv + sv) * px,
    addNb: was.addNb + (bv - sv) * px,
    addB: was.addB + (line.b ?? 0),
    addS: was.addS + (line.s ?? 0),
    floor: was.floor,
    liqSol,
    solUsd,
    /* The first pool figure stands in for the read until the next one:
       Jupiter's figure on screen is at most five seconds older than it. */
    liqAtRead: was.liqAtRead ?? liqSol,
  };
}

/** What a row shows: Jupiter's last figures, floored, plus every trade since. */
export function shown(a: Activity, f: Flow | undefined, now: number): Activity {
  /* Trades are added to Jupiter's figure, never shown without one: the relay
     may have started watching a coin halfway through its life, so what it
     saw alone is a part passed off as the whole (measured 2 Jan 2027: $2
     and 5 trades shown for a coin Jupiter had at $93 and 101). */
  if (!f || a.volumeUsd === null) return a;
  const floor = f.floor && now - f.floor.at < FLOOR_MS ? f.floor : null;
  const lift = (jup: number | null, fl: number | undefined, add: number) =>
    jup === null ? null : Math.max(jup, fl ?? 0) + add;
  return {
    volumeUsd: lift(a.volumeUsd, floor?.v, f.addV),
    buys: lift(a.buys, floor?.b, f.addB),
    sells: lift(a.sells, floor?.s, f.addS),
    netBuyUsd: a.netBuyUsd === null ? null : a.netBuyUsd + f.addNb,
  };
}

/**
 * Jupiter has just read the coin again. What the row showed a moment ago
 * becomes the floor, and counting starts over from the new read.
 */
export function rebase(f: Flow | undefined, before: Activity, now: number): Flow | undefined {
  if (!f) return undefined;
  const s = shown(before, f, now);
  return {
    addV: 0,
    addNb: 0,
    addB: 0,
    addS: 0,
    floor: { v: s.volumeUsd ?? 0, b: s.buys ?? 0, s: s.sells ?? 0, at: now },
    liqSol: f.liqSol,
    solUsd: f.solUsd,
    liqAtRead: f.liqSol,
  };
}

/**
 * A graduated coin's liquidity, moving with its pool.
 *
 * Jupiter's figure is kept and scaled by how far the pool's SOL has moved
 * since Jupiter read it. Not replaced: measured 2 Jan 2027 against 18
 * graduated coins, Jupiter's liquidity is the pool's SOL side alone for most
 * (ratio 2.0 to pool-SOL-times-two) and includes other pools for some (1.0),
 * so a figure computed here would have doubled some coins and not others.
 * Scaling moves the number with every trade and keeps Jupiter's meaning.
 * A coin still on its curve keeps Jupiter's figure: a curve is not a pool.
 */
export function poolLiquidityUsd(f: Flow | undefined, jupiterUsd: number | null): number | null {
  if (!f || jupiterUsd === null || !(jupiterUsd > 0) || f.liqSol === null || !f.liqAtRead) return null;
  return jupiterUsd * (f.liqSol / f.liqAtRead);
}
