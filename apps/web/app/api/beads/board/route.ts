import { NextResponse } from "next/server";
import { fresh } from "@/lib/cache/fresh";
import { beadToken } from "@/lib/beads/jupiter";
import {
  MIGRATED_MIN_CAP,
  MIGRATED_MIN_FEES,
  NEW_MAX_DEV_PCT,
  STRETCH_MIN_CAP,
  STRETCH_MIN_FEES,
  type BeadToken,
} from "@/lib/beads/rows";

/**
 * Beads' three columns, from the board behind Jupiter Pro's own
 * Recent / About to Graduate / Graduated page.
 *
 *   GET /api/beads/board
 *   → { fresh: BeadToken[], stretch: BeadToken[], migrated: BeadToken[] }
 *
 * Why this source: it is the only one that answers "which coins are near
 * graduation" across every launchpad, with the curve percentage and the fees
 * paid. Checked 18 Dec 2026 with Axiom's filters ($15K and 1 SOL; $20K and
 * 2 SOL): its Final Stretch held kit, RIP and SAKURA and its Migrated held
 * EARTH, ARIANNA, X, katakana, CANCER and P27 — Axiom's columns at the same
 * minute. Jupiter's public lists held two bonding coins over $15K, both
 * long-dead launchpads that never report graduating.
 *
 * cipher: an UNDOCUMENTED endpoint (datapi.jup.ag). It can change without
 * notice, so a failure here is not fatal: Beads still has the relay's live
 * launches and graduations, and /api/beads for the details. Upgrade path:
 * the relay computes the columns itself from the curves it already watches.
 *
 * Three seconds of cache: every open Beads tab on an instance shares one
 * upstream call.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 15;

/* Vercel's edge answers repeat polls for a few seconds instead of running
   this function for every visitor (31 Dec 2026: every public list was a
   cache MISS, so each poll from each person was a function run). Display
   lists only; nothing a trade is priced from is cached. */
const EDGE = { "Vercel-CDN-Cache-Control": "s-maxage=3, stale-while-revalidate=10" };

const GEMS = "https://datapi.jup.ag/v1/pools/gems";

/* Axiom's defaults, in the board's own filter names. */
const FILTERS = {
  recent: { maxDevHoldingsPercentage: NEW_MAX_DEV_PCT },
  aboutToGraduate: { minMcap: STRETCH_MIN_CAP, minFees: STRETCH_MIN_FEES },
  graduated: { minMcap: MIGRATED_MIN_CAP, minFees: MIGRATED_MIN_FEES },
};

type Pools = { pools?: { baseAsset?: Record<string, unknown>; bondingCurve?: unknown }[] };

const read = (p: Pools | undefined): BeadToken[] =>
  (p?.pools ?? []).flatMap((x) => (x.baseAsset ? [beadToken(x.baseAsset, x.bondingCurve)] : []));

export async function GET() {
  try {
    const raw = await fresh("beads:board", 3_000, async () => {
      const res = await fetch(GEMS, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(FILTERS),
        cache: "no-store",
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) throw new Error(`jupiter board ${res.status}`);
      return (await res.json()) as Record<string, Pools>;
    });
    return NextResponse.json({
      fresh: read(raw.recent),
      stretch: read(raw.aboutToGraduate),
      /* A graduated coin's curve is finished by definition. */
      migrated: read(raw.graduated).map((t) => ({ ...t, bonding: 1 })),
    }, { headers: EDGE });
  } catch {
    return NextResponse.json({ error: "board unavailable" }, { status: 502 });
  }
}
