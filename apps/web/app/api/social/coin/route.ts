import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { hasDb } from "@/lib/db/client";
import { looksLikeMint } from "@/lib/chain/tokens";
import { coinFeed } from "@/lib/social/coin-feed";

/* Public cipher fills in one coin: the terminal's Thesis tab, Following
   column and chart marks. Logic and tests: lib/social/coin-feed.ts. */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!hasDb()) return NextResponse.json({ error: "no database" }, { status: 503 });
  const q = new URL(request.url).searchParams;
  const mint = q.get("mint")?.trim() ?? "";
  if (!looksLikeMint(mint)) return NextResponse.json({ error: "bad mint" }, { status: 400 });
  const session = await getSession(request);
  const trades = await coinFeed(mint, session?.userId ?? null, q.get("following") === "1");
  return NextResponse.json({ trades }, { headers: { "cache-control": "no-store" } });
}
