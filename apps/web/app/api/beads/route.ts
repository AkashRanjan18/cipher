import { NextResponse } from "next/server";
import { fresh } from "@/lib/cache/fresh";
import { SOL_MINT } from "@/lib/chain/markets";
import { beadToken, mergeToken } from "@/lib/beads/jupiter";
import type { BeadToken } from "@/lib/beads/rows";

/**
 * Beads' details: what Jupiter knows about up to 100 coins, in ONE request.
 *
 *   GET /api/beads?mints=a,b,c
 *   → { tokens: TokenInfo[], solUsd: number | null }
 *
 * Jupiter's search takes a comma-separated list of mints and answers for all
 * of them at once — checked on 18 Dec 2026: all 40 of the relay's newest
 * launches came back, each a few seconds old, with holders, icon and
 * 5-minute trades. SOL rides along in the same request because Beads needs
 * its price to place a coin on its bonding curve (lib/beads/curve.ts).
 *
 * Authorisation: none, because it reads public market data — the same as
 * /api/token. Five seconds of cache, keyed by the exact list, so screens
 * showing the same coins share one upstream call.
 */

export const dynamic = "force-dynamic";
/* Reads one upstream. Anything still running after this is stuck. */
export const maxDuration = 15;

const SEARCH = "https://lite-api.jup.ag/tokens/v2/search";
const POOLS = "https://datapi.jup.ag/v1/pools"; // undocumented; see /api/beads/board
const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const MAX = 99; // + SOL = 100, Jupiter's ceiling per call

export async function GET(request: Request) {
  const mints = [
    ...new Set(
      (new URL(request.url).searchParams.get("mints") ?? "")
        .split(",")
        .map((m) => m.trim())
        .filter((m) => MINT.test(m)),
    ),
  ]
    .sort()
    .slice(0, MAX);
  if (mints.length === 0) return NextResponse.json({ tokens: [], solUsd: null });

  const query = [SOL_MINT, ...mints].join(",");
  /* Started first so the two Jupiter calls run side by side. */
  const richP = fresh(`beads:pools:${mints.join(",")}`, 5_000, () => pools(mints)).catch(() => new Map<string, BeadToken>());
  try {
    const raw = await fresh(`beads:${query}`, 5_000, async () => {
      const res = await fetch(`${SEARCH}?query=${query}`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) throw new Error(`jupiter ${res.status}`);
      return (await res.json()) as Record<string, unknown>[];
    });
    const all = Array.isArray(raw) ? raw.map((r) => beadToken(r)) : [];
    /* Jupiter's pool data for the same coins carries what the search leaves
       out: fees, the exact curve percentage, snipers and insiders. Preferred
       where it answers; the search alone where it does not. */
    const rich = await richP;
    for (let i = 0; i < all.length; i++) {
      const r = rich.get(all[i].mint);
      if (r) all[i] = mergeToken(all[i], r);
    }
    const sol = all.find((t) => t.mint === SOL_MINT);
    const wanted = new Set(mints);
    return NextResponse.json({
      tokens: all.filter((t) => wanted.has(t.mint)),
      solUsd: sol && sol.priceUsd > 0 ? sol.priceUsd : null,
    });
  } catch {
    return NextResponse.json({ error: "token details unavailable" }, { status: 502 });
  }
}


/* 50 coins a call (measured 18 Dec 2026), so at most two calls, in parallel. */
async function pools(mints: string[]): Promise<Map<string, BeadToken>> {
  const out = new Map<string, BeadToken>();
  const chunks: string[][] = [];
  for (let i = 0; i < mints.length; i += 50) chunks.push(mints.slice(i, i + 50));
  const answers = await Promise.all(chunks.map(async (chunk) => {
    const res = await fetch(`${POOLS}?assetIds=${chunk.join(",")}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) throw new Error(`jupiter pools ${res.status}`);
    return (await res.json()) as { pools?: { baseAsset?: Record<string, unknown>; bondingCurve?: unknown }[] };
  }));
  for (const j of answers) {
    for (const p of j.pools ?? []) {
      if (!p.baseAsset) continue;
      const t = beadToken(p.baseAsset, p.bondingCurve);
      if (!out.has(t.mint)) out.set(t.mint, t);
    }
  }
  return out;
}
