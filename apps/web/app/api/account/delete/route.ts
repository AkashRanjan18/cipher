import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { privy } from "@/lib/auth/privy";
import { hasDb } from "@/lib/db/client";
import { fundsLeft } from "@/lib/wallet/service";
import { removeSocial } from "@/lib/account/leave";

/**
 * Delete account. Refuses while the wallet holds anything: deleting the
 * login deletes the only way into that wallet. Authorisation and order only.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const DUST_SOL = 0.001;

export async function POST(request: Request) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  let body: { confirm?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  if (body.confirm !== "delete") return NextResponse.json({ error: "bad request" }, { status: 400 });

  const left = await fundsLeft(session.userId);
  if (!left) return NextResponse.json({ error: "Couldn't check your wallet just now, so nothing was deleted. Try again." }, { status: 502 });
  if (left.sol > DUST_SOL || left.coins > 0) {
    return NextResponse.json(
      {
        error: `Your wallet still holds ${left.sol.toFixed(4)} SOL${left.coins ? ` and ${left.coins} coin${left.coins > 1 ? "s" : ""}` : ""}. Withdraw it or export your key first, or you'll lose access to it. Nothing was deleted.`,
      },
      { status: 409 },
    );
  }
  try {
    if (hasDb()) await removeSocial(session.userId);
    await privy().deleteUser(session.userId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[cipher] delete account failed:", session.userId, e);
    return NextResponse.json({ error: "Something failed part-way. Contact support with your support code." }, { status: 500 });
  }
}
