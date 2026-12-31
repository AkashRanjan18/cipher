import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { hasDb } from "@/lib/db/client";
import { createPost, deletePost, isMint, listPosts, pinPost, postFeed } from "@/lib/social/posts";
import { coinNow } from "@/lib/social/post-coin";

/**
 * Posts. Logic and tests: lib/social/posts.ts.
 *
 *   GET    ?mint= | ?handle= | neither (everyone, with reposts)   public
 *   POST   { body, mint? }                            the author is the session
 *   PATCH  { id, pinned }                             author only
 *   DELETE ?id=                                       author only
 *
 * Until migrations/009-posts.sql has run, every call answers "not set up"
 * rather than an error that looks like the person's fault.
 */

export const dynamic = "force-dynamic";

const notSetUp = () => NextResponse.json({ error: "Posting isn't set up on this server yet." }, { status: 503 });
const missingTable = (e: unknown) => /relation "posts" does not exist/.test(String((e as Error)?.message ?? e));

export async function GET(request: Request) {
  if (!hasDb()) return notSetUp();
  const q = new URL(request.url).searchParams;
  const mint = q.get("mint");
  const handle = q.get("handle");
  if (mint && !isMint(mint)) return NextResponse.json({ error: "bad mint" }, { status: 400 });
  if (handle && !/^[a-z0-9_]{3,20}$/.test(handle)) return NextResponse.json({ error: "bad handle" }, { status: 400 });
  try {
    /* The viewer, only to mark their own likes and reposts. */
    const viewer = (await getSession(request))?.userId ?? null;
    const posts =
      !mint && !handle
        ? await postFeed(viewer)
        : await listPosts({ mint: mint ?? undefined, handle: handle ?? undefined, viewer });
    return NextResponse.json({ posts }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (missingTable(e)) return notSetUp();
    throw e;
  }
}

export async function POST(request: Request) {
  if (!hasDb()) return notSetUp();
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "Log in to post." }, { status: 401 });
  let body: { body?: unknown; mint?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "bad body" }, { status: 400 });
  }
  const text = typeof body.body === "string" ? body.body : "";
  const mint = body.mint == null || body.mint === "" ? null : isMint(body.mint) ? body.mint : undefined;
  if (mint === undefined) return NextResponse.json({ error: "bad mint" }, { status: 400 });
  const coin = mint ? await coinNow(mint) : null;
  try {
    const r = await createPost(session.userId, {
      body: text,
      mint,
      symbol: coin?.symbol ?? null,
      priceUsd: coin?.priceUsd ?? null,
      capUsd: coin?.capUsd ?? null,
    });
    return r.ok ? NextResponse.json({ post: r.post }) : NextResponse.json({ error: r.error }, { status: 400 });
  } catch (e) {
    if (missingTable(e)) return notSetUp();
    /* No users row yet: the person has never opened their profile. */
    if (/foreign key/.test(String((e as Error)?.message))) return NextResponse.json({ error: "Open your profile once to set it up, then post." }, { status: 400 });
    throw e;
  }
}

export async function PATCH(request: Request) {
  if (!hasDb()) return notSetUp();
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "Log in first." }, { status: 401 });
  const b = (await request.json().catch(() => ({}))) as { id?: unknown; pinned?: unknown };
  const ok = await pinPost(session.userId, String(b.id ?? ""), b.pinned === true);
  return ok ? NextResponse.json({ ok }) : NextResponse.json({ error: "not found" }, { status: 404 });
}

export async function DELETE(request: Request) {
  if (!hasDb()) return notSetUp();
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "Log in first." }, { status: 401 });
  const ok = await deletePost(session.userId, new URL(request.url).searchParams.get("id") ?? "");
  return ok ? NextResponse.json({ ok }) : NextResponse.json({ error: "not found" }, { status: 404 });
}
