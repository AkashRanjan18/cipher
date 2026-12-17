import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { isLive } from "@/lib/live/gate";
import { walletOf } from "@/lib/live/wallet";
import { holdings } from "@/lib/live/jupiter";
import { fetchPrices } from "@/lib/chain/prices";
import { SOL_MINT } from "@/lib/chain/jupiter";
import { hasDb } from "@/lib/db/client";
import { livePositions } from "@/lib/db/live-positions";
import { assemble } from "@/lib/live/positions";
import type { LivePosition } from "@/lib/live/ledger";

/**
 * The real positions panel. Authorisation and reads only; the arithmetic
 * is lib/live/positions.ts, which has tests.
 */
export const dynamic = "force-dynamic";

/* A ceiling, not a target: this route only talks to the database. Still running after
   20s is stuck, and Vercel bills its memory until it is killed (18 Dec 2026). */
export const maxDuration = 20;

export async function GET(request: Request) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (!isLive(session.userId)) return NextResponse.json({ error: "not in the real-money beta" }, { status: 403 });
  try {
    const address = await walletOf(session.userId);
    if (!address) return NextResponse.json({ positions: [] });
    const held = await holdings(address);
    const mints = Object.keys(held.tokens).filter((m) => m !== SOL_MINT).slice(0, 100);
    const [prices, symbols, booked] = await Promise.all([
      mints.length ? fetchPrices(mints) : Promise.resolve(new Map()),
      symbolsOf(mints),
      hasDb() ? livePositions(session.userId).catch(() => new Map<string, LivePosition>()) : Promise.resolve(new Map<string, LivePosition>()),
    ]);
    const tokens = Object.fromEntries(mints.map((m) => [m, held.tokens[m]]));
    return NextResponse.json({ positions: assemble({ held: tokens, prices, symbols, booked, minUsd: 0.01 }) });
  } catch (e) {
    console.error("[cipher] live positions failed:", e);
    return NextResponse.json({ error: "could not read the wallet" }, { status: 502 });
  }
}

async function symbolsOf(mints: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (mints.length === 0) return out;
  try {
    const res = await fetch(`https://datapi.jup.ag/v1/assets/search?query=${mints.join(",")}`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    for (const a of (await res.json()) as { id?: string; symbol?: string }[]) {
      if (a.id && a.symbol) out.set(a.id, a.symbol);
    }
  } catch {
    /* names are cosmetic: the panel falls back to the mint */
  }
  return out;
}
