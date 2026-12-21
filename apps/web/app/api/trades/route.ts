import { NextResponse } from "next/server";
import { looksLikeMint } from "@/lib/chain/tokens";
import { recentTrades } from "@/lib/chain/trades";

/* The Trades column in the terminal. Authorisation-free and logic-free: the
   work and its tests are in lib/chain/trades.ts. */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const mint = new URL(request.url).searchParams.get("mint")?.trim() ?? "";
  if (!looksLikeMint(mint)) return NextResponse.json({ error: "bad mint" }, { status: 400 });
  const trades = await recentTrades(mint);
  if (trades === null) return NextResponse.json({ error: "trades unavailable" }, { status: 502 });
  return NextResponse.json({ trades }, { headers: { "cache-control": "no-store" } });
}
