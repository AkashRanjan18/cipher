import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { hasDb } from "@/lib/db/client";
import { notices, markAllRead } from "@/lib/db/notifications";

/** The bell: what happened while the tab was closed. Signed-in users only. */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (!hasDb()) return NextResponse.json({ items: [], unread: 0 });
  try {
    return NextResponse.json(await notices(session.userId));
  } catch (e) {
    console.error("[cipher] notifications failed:", e);
    return NextResponse.json({ error: "could not load notifications" }, { status: 502 });
  }
}

/** Mark everything read: opening the bell is reading it. */
export async function POST(request: Request) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  if (!hasDb()) return NextResponse.json({ ok: true });
  try {
    await markAllRead(session.userId, Date.now());
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[cipher] notifications read failed:", e);
    return NextResponse.json({ error: "could not mark read" }, { status: 502 });
  }
}
