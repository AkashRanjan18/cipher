import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { hasDb } from "@/lib/db/client";
import { canPush, parseSubscription, subscribe, unsubscribe } from "@/lib/push/send";

/** Turn alerts on or off for one device. Signed-in users only. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (!hasDb() || !canPush()) return NextResponse.json({ error: "alerts are not set up on this server" }, { status: 503 });
  let b: { subscription?: unknown; off?: unknown };
  try {
    b = await request.json();
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  const s = parseSubscription(b.subscription);
  if (!s) return NextResponse.json({ error: "bad subscription" }, { status: 400 });
  try {
    if (b.off === true) await unsubscribe(session.userId, s.endpoint);
    else await subscribe(session.userId, s, Date.now());
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[cipher] push subscribe failed:", e);
    return NextResponse.json({ error: "could not save" }, { status: 502 });
  }
}
