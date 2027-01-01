import { NextResponse } from "next/server";
import { looksLikeMint } from "@/lib/chain/tokens";
import { FRAMES, type Frame } from "@/lib/discover/view";
import { pooled, sparkFor } from "@/lib/discover/sparks";

/**
 * /api/discover/sparks?frame=24h&mints=a,b,c: the row charts for Discover.
 * Authorisation and validation only; the work is lib/discover/sparks.ts.
 */
export const dynamic = "force-dynamic";

const MAX = 40;

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const frame = q.get("frame") ?? "24h";
  if (!(FRAMES as readonly string[]).includes(frame)) {
    return NextResponse.json({ error: "bad frame" }, { status: 400 });
  }
  /* Every mint is checked before it reaches an upstream URL. */
  const mints = [...new Set((q.get("mints") ?? "").split(",").filter(looksLikeMint))].slice(0, MAX);
  const got = await pooled(mints, 8, (m) => sparkFor(m, frame as Frame));
  const sparks: Record<string, unknown> = {};
  mints.forEach((m, i) => (sparks[m] = got[i]));
  return NextResponse.json(
    { sparks },
    { headers: { "Vercel-CDN-Cache-Control": "s-maxage=60, stale-while-revalidate=120" } },
  );
}
