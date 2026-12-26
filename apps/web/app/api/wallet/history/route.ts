import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { walletHistory } from "@/lib/wallet/service";

/** Your wallet's history, read from the chain. Authorisation only. */
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: Request) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  const before = new URL(request.url).searchParams.get("before") ?? undefined;
  if (before && !/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(before)) return NextResponse.json({ error: "bad cursor" }, { status: 400 });
  try {
    const h = await walletHistory(session.userId, before);
    if (!h) return NextResponse.json({ error: "no wallet" }, { status: 404 });
    return NextResponse.json(h, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("[cipher] wallet history failed:", e);
    return NextResponse.json({ error: "could not read history" }, { status: 502 });
  }
}
