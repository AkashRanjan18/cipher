import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { hasDb } from "@/lib/db/client";
import { recordViews } from "@/lib/social/posts";

/**
 * Posts that were on someone's screen. The viewer is the signed-in person,
 * or, signed out, a random id that browser keeps — so a count is viewing
 * sessions, as fomo counts them, and reloading does not add to it.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!hasDb()) return NextResponse.json({ ok: false }, { status: 503 });
  const b = (await request.json().catch(() => ({}))) as { ids?: unknown; anon?: unknown };
  const ids = Array.isArray(b.ids) ? b.ids.map(String) : [];
  const session = await getSession(request);
  const anon = typeof b.anon === "string" && /^[a-z0-9]{12,40}$/.test(b.anon) ? `anon:${b.anon}` : null;
  const viewer = session?.userId ?? anon;
  if (!viewer) return NextResponse.json({ ok: false }, { status: 400 });
  return NextResponse.json({ counted: await recordViews(viewer, ids) });
}
