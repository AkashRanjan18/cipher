import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { buildWithdraw } from "@/lib/wallet/service";

/** Withdraw, step 1: checks, then an unsigned transfer. Authorisation only; logic in lib/wallet. */
export const dynamic = "force-dynamic";
export const maxDuration = 20;

export async function POST(request: Request) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ ok: false, message: "Sign in first." }, { status: 401 });
  let body: { to?: unknown; lamports?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "bad request" }, { status: 400 });
  }
  if (typeof body.to !== "string" || typeof body.lamports !== "number") {
    return NextResponse.json({ ok: false, message: "bad request" }, { status: 400 });
  }
  try {
    const r = await buildWithdraw(session.userId, body.to.trim(), body.lamports);
    return NextResponse.json(r, { status: r.ok ? 200 : 400 });
  } catch (e) {
    console.error("[cipher] withdraw build failed:", e);
    return NextResponse.json({ ok: false, message: "Couldn't reach Solana just now. Nothing was sent." }, { status: 502 });
  }
}
