import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { walletBalance } from "@/lib/wallet/service";

/** Your own wallet's balance, for everyone signed in (not only LIVE_USERS). Authorisation only. */
export const dynamic = "force-dynamic";
export const maxDuration = 20;

export async function GET(request: Request) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  try {
    const balance = await walletBalance(session.userId);
    if (!balance) return NextResponse.json({ error: "no wallet" }, { status: 404 });
    return NextResponse.json(balance, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("[cipher] wallet balance failed:", e);
    return NextResponse.json({ error: "could not read the wallet" }, { status: 502 });
  }
}
