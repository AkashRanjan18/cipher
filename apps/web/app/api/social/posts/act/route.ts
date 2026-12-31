import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { hasDb } from "@/lib/db/client";
import { setLike, setRepost } from "@/lib/social/posts";

/** Like / unlike / repost / unrepost one post. The person is the session. */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!hasDb()) return NextResponse.json({ error: "not set up" }, { status: 503 });
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "Log in first." }, { status: 401 });
  const b = (await request.json().catch(() => ({}))) as { id?: unknown; action?: unknown };
  const id = String(b.id ?? "");
  switch (b.action) {
    case "like":
    case "unlike":
      return NextResponse.json({ liked: await setLike(session.userId, id, b.action === "like") });
    case "repost":
    case "unrepost":
      return NextResponse.json({ reposted: await setRepost(session.userId, id, b.action === "repost") });
    default:
      return NextResponse.json({ error: "bad action" }, { status: 400 });
  }
}
