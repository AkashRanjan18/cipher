import type { TokenInfo, WindowKey } from "../chain/tokens.ts";

/**
 * What the Discover table shows for one coin over one timeframe, and the
 * sorting and summary over a list of them. Pure, so it is tested.
 *
 * The timeframe changes the CHANGE, VOLUME and TRADES columns: those are the
 * figures Jupiter reports per window. Price, cap, liquidity and holders are
 * the coin now and do not have a window.
 */

export type Frame = WindowKey; // "5m" | "1h" | "4h" | "24h"
export const FRAMES: Frame[] = ["5m", "1h", "4h", "24h"];

export interface Line {
  token: TokenInfo;
  /** The list's own order, 1-based: what "#" shows and what sort returns to. */
  rank: number;
  change: number | null;
  volume: number | null;
  buys: number | null;
  sells: number | null;
  /** Share of the window's trades that were buys, 0..1; null with no trades. */
  buyShare: number | null;
}

export function line(token: TokenInfo, rank: number, frame: Frame): Line {
  const w = token.windows?.[frame] ?? null;
  /* 24h has its own top-level figures, which exist even when Jupiter sent no
     window block; the shorter windows have nothing else to fall back on. */
  const change = w?.priceChangePct ?? (frame === "24h" ? token.change24h : null);
  const volume = w ? w.buyVolumeUsd + w.sellVolumeUsd : frame === "24h" ? token.volume24hUsd : null;
  const buys = w?.buys ?? null;
  const sells = w?.sells ?? null;
  const total = (buys ?? 0) + (sells ?? 0);
  return { token, rank, change, volume, buys, sells, buyShare: total > 0 ? (buys ?? 0) / total : null };
}

export type SortKey = "rank" | "change" | "cap" | "liquidity" | "volume" | "trades" | "holders";

const VALUE: Record<SortKey, (l: Line) => number | null> = {
  rank: (l) => -l.rank,
  change: (l) => l.change,
  cap: (l) => l.token.fdv ?? l.token.mcap,
  liquidity: (l) => l.token.liquidityUsd || null,
  volume: (l) => l.volume,
  trades: (l) => (l.buys === null && l.sells === null ? null : (l.buys ?? 0) + (l.sells ?? 0)),
  holders: (l) => l.token.holderCount || null,
};

/**
 * Highest first by default. Unknown values always sink to the bottom, in
 * either direction: a coin with no 5m figure is not "the lowest 5m change",
 * and sorting it to the top of an ascending list would say it was.
 */
export function sortLines(lines: Line[], key: SortKey, desc = true): Line[] {
  const v = VALUE[key];
  return [...lines].sort((a, b) => {
    const x = v(a);
    const y = v(b);
    if (x === null && y === null) return a.rank - b.rank;
    if (x === null) return 1;
    if (y === null) return -1;
    return desc ? y - x : x - y;
  });
}

export interface Breadth {
  up: number;
  down: number;
  volume: number;
  /** The largest move either way in the window. */
  mover: Line | null;
}

/** The strip above the table: how the list as a whole moved in the window. */
export function breadth(lines: Line[]): Breadth {
  let up = 0;
  let down = 0;
  let volume = 0;
  let mover: Line | null = null;
  for (const l of lines) {
    if (l.change !== null) {
      if (l.change > 0) up++;
      else if (l.change < 0) down++;
      if (!mover || Math.abs(l.change) > Math.abs(mover.change ?? 0)) mover = l;
    }
    volume += l.volume ?? 0;
  }
  return { up, down, volume, mover };
}

/** Symbol, name, or a pasted mint. */
export function matches(t: TokenInfo, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return t.symbol.toLowerCase().includes(s) || t.name.toLowerCase().includes(s) || t.mint.toLowerCase() === s;
}

/** "3m", "5h", "12d", "2y". Null with no birth date. */
export function age(createdAt: string | null, now: number): string | null {
  if (!createdAt) return null;
  const s = (now - Date.parse(createdAt)) / 1000;
  if (!Number.isFinite(s) || s < 0) return null;
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 365 * 86400) return `${Math.floor(s / 86400)}d`;
  return `${Math.floor(s / (365 * 86400))}y`;
}
