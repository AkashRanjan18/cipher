import type { TokenInfo, WindowKey } from "../chain/tokens.ts";
import { addLine, rebase, shown, type Activity, type Flow, type RelayLine } from "../beads/live-flow.ts";

/**
 * Each trade the relay sees, added to a coin's Jupiter record in every
 * window (5m, 1h, 6h, 24h), for the lists outside Beads: Discover and the
 * home panels. The rules are Beads' (lib/beads/live-flow.ts), kept per
 * window because each window has its own figures to floor:
 *
 *   a trade lands          -> it is added to every window's volume and count
 *   Jupiter reads again    -> what was shown becomes that window's floor, the
 *                             adds start over, so a trade is counted once
 *   no Jupiter figure yet  -> nothing is added (a part is not the whole)
 *
 * A trade counts toward every window because it happened just now, and
 * "now" is inside all four. Trades leaving a window at its far end are
 * Jupiter's to subtract at its next read, within FLOOR_MS.
 *
 * Pure, so it is tested (lib/live/__tests__/token-flow.test.ts).
 */

export const WINDOWS: WindowKey[] = ["5m", "1h", "6h", "24h"];
export type Flows = Partial<Record<WindowKey, Flow>>;

export function activityOf(t: TokenInfo, k: WindowKey): Activity {
  const w = t.windows?.[k];
  if (w) return { volumeUsd: w.buyVolumeUsd + w.sellVolumeUsd, netBuyUsd: w.buyVolumeUsd - w.sellVolumeUsd, buys: w.buys, sells: w.sells };
  /* 24h has a top-level volume even without a window block; no counts. */
  if (k === "24h" && t.volume24hUsd !== null) return { volumeUsd: t.volume24hUsd, netBuyUsd: null, buys: null, sells: null };
  return { volumeUsd: null, netBuyUsd: null, buys: null, sells: null };
}

/** A relay line, counted into every window. */
export function addToAll(f: Flows | undefined, line: RelayLine): Flows {
  const out: Flows = {};
  for (const k of WINDOWS) out[k] = addLine(f?.[k], line);
  return out;
}

/** Jupiter has a new record for the coin: each window floors at what it showed under the old one. */
export function rebaseAll(f: Flows | undefined, before: TokenInfo, now: number): Flows | undefined {
  if (!f) return undefined;
  const out: Flows = {};
  for (const k of WINDOWS) out[k] = rebase(f[k], activityOf(before, k), now);
  return out;
}

/** The record as shown: Jupiter's windows plus the trades since. Same object back when nothing was added. */
export function withFlows(t: TokenInfo, f: Flows | undefined, now: number): TokenInfo {
  if (!f) return t;
  let changed = false;
  const windows = { ...t.windows };
  for (const k of WINDOWS) {
    const w = t.windows?.[k];
    if (!w) continue;
    const a = activityOf(t, k);
    const s = shown(a, f[k], now);
    if (s === a || s.volumeUsd === null) continue;
    const net = s.netBuyUsd ?? a.netBuyUsd ?? 0;
    /* Volume and net buying back into buy and sell volume: buy - sell = net, buy + sell = volume. */
    const buyVolumeUsd = Math.max(0, (s.volumeUsd + net) / 2);
    const sellVolumeUsd = Math.max(0, s.volumeUsd - buyVolumeUsd);
    if (buyVolumeUsd === w.buyVolumeUsd && sellVolumeUsd === w.sellVolumeUsd && s.buys === w.buys && s.sells === w.sells) continue;
    windows[k] = { ...w, buyVolumeUsd, sellVolumeUsd, buys: s.buys ?? w.buys, sells: s.sells ?? w.sells };
    changed = true;
  }
  if (!changed) return t;
  const day = windows["24h"];
  return { ...t, windows, volume24hUsd: day ? day.buyVolumeUsd + day.sellVolumeUsd : t.volume24hUsd };
}
