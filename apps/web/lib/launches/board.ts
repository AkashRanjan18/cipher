import { beadToken } from "../beads/jupiter.ts";
import { beadRow, type Bead, type BeadToken, type Sources } from "../beads/rows.ts";

/**
 * THE LAUNCHES BOARD (29 Dec 2026): every new coin Jupiter knows, not 30.
 *
 * Jupiter's board (datapi.jup.ag/v1/pools/gems, the data behind Jupiter
 * Pro) answers at most 30 coins per list. GMGN's trenches show hundreds.
 * Measured the same day: asking once gave 30 / 30 / 30; asking in market-cap
 * slices gave 234 / 211 / 240 different coins, each inside its slice. So the
 * board is asked once per slice and the answers are merged.
 *
 * NO COLUMN RULES. Beads keeps Axiom's defaults (creator under 20%, $15K
 * and 1 SOL of fees, ...). Launches shows everything, the way GMGN does, and
 * the trader's own Filter buttons do the narrowing (lib/launches/view.ts).
 * Two things are still left out: legacy coins (SOL, BONK), which never had a
 * launch, and coins with no name and no price, which are not yet anything.
 *
 * cipher: datapi.jup.ag is UNDOCUMENTED, as Beads already notes. Ten POSTs
 * per refresh, shared by every visitor through lib/cache/fresh.ts.
 */

export const GEMS = "https://datapi.jup.ag/v1/pools/gems";

/** Market-cap slices, in USD. Dense where new coins are ($2K-$8K), wide above. */
export const SLICES: [number, number][] = [
  [0, 3_000],
  [3_000, 4_000],
  [4_000, 5_000],
  [5_000, 6_500],
  [6_500, 8_500],
  [8_500, 12_000],
  [12_000, 20_000],
  [20_000, 35_000],
  [35_000, 70_000],
  [70_000, 1e12],
];

/** Rows per lane sent to a browser. Enough for GMGN's scroll, small enough for a phone. */
export const PER_LANE = 200;

const CATS = ["recent", "aboutToGraduate", "graduated"] as const;
type Cat = (typeof CATS)[number];
export type Pools = { pools?: { baseAsset?: Record<string, unknown>; bondingCurve?: unknown }[] };
export type Answer = Partial<Record<Cat, Pools>>;

/** The body of one slice's request: the same slice asked of all three lists. */
export const sliceBody = ([lo, hi]: [number, number]) =>
  Object.fromEntries(CATS.map((c) => [c, { minMcap: lo, maxMcap: hi }]));

export interface LaunchBoard {
  fresh: Bead[];
  stretch: Bead[];
  migrated: Bead[];
  at: number;
}

/**
 * Every slice's answer in, three lanes out. PURE.
 *
 * A coin can come back in two lists (a coin at 90% of its curve is both
 * recent and about to graduate); the furthest-along list wins, so no coin
 * shows twice.
 */
export function mergeBoard(answers: Answer[], now: number): LaunchBoard {
  const where = new Map<string, Cat>();
  const tokens: Record<string, BeadToken> = {};
  const rank: Record<Cat, number> = { recent: 0, aboutToGraduate: 1, graduated: 2 };
  for (const a of answers) {
    for (const cat of CATS) {
      for (const p of a[cat]?.pools ?? []) {
        if (!p.baseAsset) continue;
        const t = beadToken(p.baseAsset, p.bondingCurve);
        if (!t.mint || t.lifecycle === "legacy") continue;
        const was = where.get(t.mint);
        if (was !== undefined && rank[was] >= rank[cat]) continue;
        where.set(t.mint, cat);
        tokens[t.mint] = cat === "graduated" ? { ...t, bonding: 1 } : t;
      }
    }
  }
  const s: Sources = { launches: [], graduations: [], jupiter: tokens, live: {}, solUsd: null, now };
  const out: LaunchBoard = { fresh: [], stretch: [], migrated: [], at: now };
  for (const [mint, cat] of where) {
    const b = beadRow(mint, s, undefined, undefined);
    if (!b || (!b.symbol && b.priceUsd === null)) continue;
    (cat === "graduated" ? out.migrated : cat === "aboutToGraduate" ? out.stretch : out.fresh).push(b);
  }
  const newest = (a: Bead, b: Bead) => (b.createdAt ?? 0) - (a.createdAt ?? 0);
  out.fresh.sort(newest);
  out.stretch.sort((a, b) => (b.progress ?? 0) - (a.progress ?? 0) || newest(a, b));
  out.migrated.sort((a, b) => (b.graduatedAt ?? b.createdAt ?? 0) - (a.graduatedAt ?? a.createdAt ?? 0));
  out.fresh = out.fresh.slice(0, PER_LANE);
  out.stretch = out.stretch.slice(0, PER_LANE);
  out.migrated = out.migrated.slice(0, PER_LANE);
  return out;
}

/** Ask every slice at once. A slice that fails is skipped, not fatal; all failing is. */
export async function readBoard(fetcher: typeof fetch = fetch, now = Date.now()): Promise<LaunchBoard> {
  const answers = await Promise.all(
    SLICES.map((slice) =>
      fetcher(GEMS, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(sliceBody(slice)),
        cache: "no-store",
        signal: AbortSignal.timeout(8_000),
      })
        .then((r) => (r.ok ? (r.json() as Promise<Answer>) : null))
        .catch(() => null),
    ),
  );
  const got = answers.filter((a): a is Answer => a !== null);
  if (got.length === 0) throw new Error("jupiter board unreachable");
  return mergeBoard(got, now);
}
