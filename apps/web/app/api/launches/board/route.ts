import { NextResponse } from "next/server";
import { fresh } from "@/lib/cache/fresh";
import { readBoard } from "@/lib/launches/board";

/* Public market data, no account involved. The logic is lib/launches/board.ts. */

export const dynamic = "force-dynamic";
export const maxDuration = 15;

/* Vercel's edge answers repeat polls for a few seconds instead of running
   this function for every visitor (31 Dec 2026: every public list was a
   cache MISS, so each poll from each person was a function run). Display
   lists only; nothing a trade is priced from is cached. */
const EDGE = { "Vercel-CDN-Cache-Control": "s-maxage=3, stale-while-revalidate=10" };

export async function GET() {
  try {
    return NextResponse.json(await fresh("launches:board", 5_000, () => readBoard()), { headers: EDGE });
  } catch {
    return NextResponse.json({ error: "board unavailable" }, { status: 502 });
  }
}
