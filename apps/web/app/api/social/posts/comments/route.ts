import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { hasDb } from "@/lib/db/client";
import { addComment, deleteComment, listComments } from "@/lib/social/posts";

/**
 *   GET    ?post=          a post's comments, oldest first; public
 *   POST   { post, body }  the author is the session
 *   DELETE ?id=            the comment's author or the post's author
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!hasDb()) return NextResponse.json({ error: "not set up" }, { status: 503 });
  const post = new URL(request.url).searchParams.get("post") ?? "";
  return NextResponse.json({ comments: await listComments(post) }, { headers: { "cache-control": "no-store" } });
}

export async function POST(request: Request) {
  if (!hasDb()) return NextResponse.json({ error: "not set up" }, { status: 503 });
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "Log in to comment." }, { status: 401 });
  const b = (await request.json().catch(() => ({}))) as { post?: unknown; body?: unknown };
  const r = await addComment(session.userId, String(b.post ?? ""), typeof b.body === "string" ? b.body : "");
  return r.ok ? NextResponse.json({ comment: r.comment }) : NextResponse.json({ error: r.error }, { status: 400 });
}

export async function DELETE(request: Request) {
  if (!hasDb()) return NextResponse.json({ error: "not set up" }, { status: 503 });
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "Log in first." }, { status: 401 });
  const ok = await deleteComment(session.userId, new URL(request.url).searchParams.get("id") ?? "");
  return ok ? NextResponse.json({ ok }) : NextResponse.json({ error: "not found" }, { status: 404 });
}
