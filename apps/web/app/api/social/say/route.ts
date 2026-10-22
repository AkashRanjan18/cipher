import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { hasDb } from "@/lib/db/client";
import { profileByHandle } from "@/lib/social/profiles";
import { recordSay } from "@/lib/social/leaders";

/**
 * "Use this order" just happened: write down whose sentence it was.
 *
 * THE AUTHOR IS RESOLVED HERE, FROM A HANDLE, and never taken from the body
 * as a user id. The browser knows handles because they are public; user ids
 * are not its business, and a route that accepted one would let anyone credit
 * anyone. The taker is the session and is never read from the request at all.
 *
 * Fire-and-forget by design. The handover already happened in the browser the
 * instant the button was pressed — the sentence is in the bar whatever this
 * returns. A failure here costs the leaderboard one data point and costs the
 * person nothing, which is the right way round.
 */

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!hasDb()) return NextResponse.json({ error: "no database" }, { status: 503 });
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "not signed in" }, { status: 401 });

  let body: { handle?: unknown; mint?: unknown; sentence?: unknown; fillId?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "bad body" }, { status: 400 });
  }

  const handle = typeof body.handle === "string" ? body.handle : "";
  const mint = typeof body.mint === "string" ? body.mint : "";
  const sentence = typeof body.sentence === "string" ? body.sentence.trim() : "";
  const fillId = typeof body.fillId === "string" && body.fillId ? body.fillId : null;
  if (!handle || !mint || !sentence) {
    return NextResponse.json({ error: "handle, mint and sentence are required" }, { status: 400 });
  }

  const author = await profileByHandle(handle);
  // A handle nobody owns is not an error worth a red reply — it is a stale
  // feed row, and the person still got their sentence.
  if (!author) return NextResponse.json({ recorded: false });

  const id = await recordSay(author.userId, session.userId, mint, sentence, fillId);
  return NextResponse.json({ recorded: id !== null });
}
