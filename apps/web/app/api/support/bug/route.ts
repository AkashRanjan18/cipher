import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { hasDb } from "@/lib/db/client";
import { saveBugReport } from "@/lib/account/leave";

/** Report a bug. Signed-out reports are accepted too: a broken login is a bug. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await getSession(request).catch(() => null);
  let body: { message?: unknown; page?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message || message.length > 4000) return NextResponse.json({ error: "Write what went wrong (up to 4,000 characters)." }, { status: 400 });
  if (!hasDb()) return NextResponse.json({ error: "Bug reports aren't set up yet." }, { status: 503 });
  const saved = await saveBugReport({
    userId: session?.userId ?? null,
    message,
    page: typeof body.page === "string" ? body.page.slice(0, 300) : null,
    browser: request.headers.get("user-agent")?.slice(0, 300) ?? null,
  });
  if (!saved) return NextResponse.json({ error: "Bug reports aren't set up yet." }, { status: 503 });
  return NextResponse.json({ ok: true });
}
