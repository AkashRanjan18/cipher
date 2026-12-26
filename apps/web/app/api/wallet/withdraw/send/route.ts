import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { sendWithdraw } from "@/lib/wallet/service";

/** Withdraw, step 2: relay the signed transfer after re-checking it. Authorisation only. */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ status: "failed", message: "Sign in first." }, { status: 401 });
  let body: { signed?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ status: "failed", message: "bad request" }, { status: 400 });
  }
  if (typeof body.signed !== "string" || body.signed.length > 2000) {
    return NextResponse.json({ status: "failed", message: "bad request" }, { status: 400 });
  }
  try {
    return NextResponse.json(await sendWithdraw(session.userId, body.signed));
  } catch (e) {
    console.error("[cipher] withdraw send failed:", e);
    return NextResponse.json({ status: "failed", message: "Couldn't reach Solana. Check History before trying again." }, { status: 502 });
  }
}
