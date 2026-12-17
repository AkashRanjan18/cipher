import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { isLive, maxUsd } from "@/lib/live/gate";
import { walletOf } from "@/lib/live/wallet";
import { holdings } from "@/lib/live/jupiter";
import { fetchPrices } from "@/lib/chain/prices";
import { SOL_MINT } from "@/lib/chain/jupiter";

/**
 * Is this person trading real money, and what does their wallet hold.
 *
 * `userId` is returned to its own owner so the id that goes in LIVE_USERS
 * can be read off this route rather than dug out of a dashboard.
 */
export const dynamic = "force-dynamic";

/* A ceiling, not a target: this route only talks to the database. Still running after
   20s is stuck, and Vercel bills its memory until it is killed (18 Dec 2026). */
export const maxDuration = 20;

export async function GET(request: Request) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ live: false }, { status: 401 });
  if (!isLive(session.userId)) return NextResponse.json({ live: false, userId: session.userId });

  try {
    const address = await walletOf(session.userId);
    if (!address) return NextResponse.json({ live: false, userId: session.userId, error: "no wallet" });
    const [held, prices] = await Promise.all([holdings(address), fetchPrices([SOL_MINT])]);
    return NextResponse.json({
      live: true,
      userId: session.userId,
      address,
      sol: Number(held.lamports) / 1e9,
      solUsd: prices.get(SOL_MINT)?.usd ?? null,
      capUsd: maxUsd(),
      tokens: held.tokens,
    });
  } catch (e) {
    console.error("[cipher] live account failed:", e);
    return NextResponse.json(
      { live: true, userId: session.userId, error: "could not read the wallet" },
      { status: 502 },
    );
  }
}
